package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
	"golang.org/x/crypto/bcrypt"
)

//go:embed schema.sql
var schema string

type application struct{ db *sql.DB }
type user struct {
	Name   string `json:"name"`
	Tenant string `json:"tenant"`
	Role   string `json:"role"`
}
type order struct {
	ID       int64  `json:"id"`
	Number   string `json:"number"`
	Owner    string `json:"owner"`
	Tenant   string `json:"tenant"`
	Quantity int    `json:"quantity"`
	Price    int64  `json:"-"`
	Total    int64  `json:"-"`
	Status   string `json:"status"`
}

func decimalString(units int64) string {
	return fmt.Sprintf("%d.%08d", units/100000000, units%100000000)
}
func (o order) MarshalJSON() ([]byte, error) {
	type plain order
	return json.Marshal(struct {
		plain
		Price string `json:"price"`
		Total string `json:"total"`
	}{plain(o), decimalString(o.Price), decimalString(o.Total)})
}

type appError struct {
	status  int
	message string
}

func (e *appError) Error() string           { return e.message }
func fail(status int, message string) error { return &appError{status, message} }
func respond(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}
func report(w http.ResponseWriter, err error) {
	var e *appError
	if errors.As(err, &e) {
		respond(w, e.status, map[string]string{"error": e.message})
	} else {
		log.Printf("request failed: %v", err)
		respond(w, 500, map[string]string{"error": "Request failed"})
	}
}
func decode(w http.ResponseWriter, r *http.Request, v any) error {
	r.Body = http.MaxBytesReader(w, r.Body, 16384)
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if err := d.Decode(v); err != nil {
		return fail(400, "Invalid request")
	}
	if d.Decode(new(any)) != io.EOF {
		return fail(400, "Invalid trailing request data")
	}
	return nil
}
func digest(s string) string { v := sha256.Sum256([]byte(s)); return hex.EncodeToString(v[:]) }
func (a *application) current(r *http.Request) (user, error) {
	var u user
	c, err := r.Cookie("orders_session")
	if err != nil {
		return u, fail(401, "Please sign in")
	}
	err = a.db.QueryRowContext(r.Context(), `SELECT u.name,u.tenant,u.role FROM sessions s JOIN app_users u ON u.name=s.username WHERE s.token_hash=$1 AND s.expires_at>now()`, digest(c.Value)).Scan(&u.Name, &u.Tenant, &u.Role)
	if errors.Is(err, sql.ErrNoRows) {
		return u, fail(401, "Session expired")
	}
	return u, err
}
func priceUnits(value string) (int64, error) {
	parts := strings.Split(value, ".")
	if len(parts) > 2 || len(parts[0]) == 0 {
		return 0, fail(400, "Invalid price")
	}
	for _, c := range value {
		if c != '.' && (c < '0' || c > '9') {
			return 0, fail(400, "Invalid price")
		}
	}
	whole, err := strconv.ParseInt(parts[0], 10, 64)
	if err != nil || whole > 1000000 {
		return 0, fail(400, "Price exceeds limit")
	}
	fraction := "00000000"
	if len(parts) == 2 {
		if len(parts[1]) < 1 || len(parts[1]) > 8 {
			return 0, fail(400, "Use at most eight decimal places")
		}
		fraction = parts[1] + strings.Repeat("0", 8-len(parts[1]))
	}
	cents, err := strconv.ParseInt(fraction, 10, 64)
	if err != nil {
		return 0, fail(400, "Invalid price")
	}
	units := whole*100000000 + cents
	if units > 100000000000000 {
		return 0, fail(400, "Price exceeds limit")
	}
	return units, nil
}

const columns = "id,number,owner_name,tenant,quantity,price_units,total_units,status"

func scan(row interface{ Scan(...any) error }) (order, error) {
	var o order
	err := row.Scan(&o.ID, &o.Number, &o.Owner, &o.Tenant, &o.Quantity, &o.Price, &o.Total, &o.Status)
	return o, err
}
func canAccess(u user, o order) bool {
	return u.Tenant == o.Tenant && (u.Name == o.Owner || u.Role == "manager")
}
func (a *application) transition(ctx context.Context, u user, id int64, action string, approve bool, afterUpdate func() error) (order, error) {
	tx, err := a.db.BeginTx(ctx, nil)
	if err != nil {
		return order{}, err
	}
	defer tx.Rollback()
	o, err := scan(tx.QueryRowContext(ctx, "SELECT "+columns+" FROM orders WHERE id=$1 FOR UPDATE", id))
	if errors.Is(err, sql.ErrNoRows) {
		return o, fail(404, "Order not found")
	}
	if err != nil {
		return o, err
	}
	if !canAccess(u, o) {
		return o, fail(404, "Order not found")
	}
	if action == "submit" {
		if u.Role != "employee" {
			return o, fail(403, "Employee execute grant required")
		}
		if u.Name != o.Owner {
			return o, fail(403, "Only the owner can submit")
		}
		if o.Status != "Draft" {
			return o, fail(409, "Only draft orders can be submitted")
		}
		o.Total = int64(o.Quantity) * o.Price
		o.Status = "Submitted"
	} else {
		if u.Role != "manager" {
			return o, fail(403, "Manager role required")
		}
		if o.Status != "Submitted" {
			return o, fail(409, "Only submitted orders can be reviewed")
		}
		o.Status = "Rejected"
		if approve {
			o.Status = "Approved"
		}
	}
	_, err = tx.ExecContext(ctx, "UPDATE orders SET status=$1,total_units=$2 WHERE id=$3", o.Status, o.Total, o.ID)
	if err != nil {
		return o, err
	}
	if afterUpdate != nil {
		if err = afterUpdate(); err != nil {
			return o, err
		}
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO order_events(order_id,kind,actor) VALUES($1,$2,$3)", o.ID, o.Status, u.Name)
	if err != nil {
		return o, err
	}
	if err = tx.Commit(); err != nil {
		return o, err
	}
	return o, nil
}
func (a *application) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		if err := a.db.PingContext(r.Context()); err != nil {
			report(w, err)
			return
		}
		respond(w, 200, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("POST /auth/login", func(w http.ResponseWriter, r *http.Request) {
		var input struct {
			Username string `json:"username"`
			Password string `json:"password"`
		}
		if err := decode(w, r, &input); err != nil {
			report(w, err)
			return
		}
		var u user
		var password string
		err := a.db.QueryRowContext(r.Context(), "SELECT name,tenant,role,password_hash FROM app_users WHERE name=$1", input.Username).Scan(&u.Name, &u.Tenant, &u.Role, &password)
		if err != nil || bcrypt.CompareHashAndPassword([]byte(password), []byte(input.Password)) != nil {
			report(w, fail(401, "Invalid credentials"))
			return
		}
		token := make([]byte, 32)
		if _, err = rand.Read(token); err != nil {
			report(w, err)
			return
		}
		value := hex.EncodeToString(token)
		_, err = a.db.ExecContext(r.Context(), "INSERT INTO sessions(token_hash,username,expires_at) VALUES($1,$2,$3)", digest(value), u.Name, time.Now().Add(8*time.Hour))
		if err != nil {
			report(w, err)
			return
		}
		http.SetCookie(w, &http.Cookie{Name: "orders_session", Value: value, Path: "/", HttpOnly: true, Secure: os.Getenv("COOKIE_SECURE") == "true", SameSite: http.SameSiteStrictMode, MaxAge: 28800})
		respond(w, 200, u)
	})
	mux.HandleFunc("POST /auth/logout", func(w http.ResponseWriter, r *http.Request) {
		if c, err := r.Cookie("orders_session"); err == nil {
			if _, err = a.db.ExecContext(r.Context(), "DELETE FROM sessions WHERE token_hash=$1", digest(c.Value)); err != nil {
				report(w, err)
				return
			}
		}
		http.SetCookie(w, &http.Cookie{Name: "orders_session", Value: "", Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: -1})
		respond(w, 200, map[string]bool{"ok": true})
	})
	mux.HandleFunc("GET /me", func(w http.ResponseWriter, r *http.Request) {
		u, err := a.current(r)
		if err != nil {
			report(w, err)
			return
		}
		respond(w, 200, u)
	})
	mux.HandleFunc("GET /orders", func(w http.ResponseWriter, r *http.Request) {
		u, err := a.current(r)
		if err != nil {
			report(w, err)
			return
		}
		rows, err := a.db.QueryContext(r.Context(), "SELECT "+columns+" FROM orders WHERE tenant=$1 AND (owner_name=$2 OR $3='manager') ORDER BY id DESC LIMIT 100", u.Tenant, u.Name, u.Role)
		if err != nil {
			report(w, err)
			return
		}
		defer rows.Close()
		items := []order{}
		for rows.Next() {
			o, err := scan(rows)
			if err != nil {
				report(w, err)
				return
			}
			items = append(items, o)
		}
		if err = rows.Err(); err != nil {
			report(w, err)
			return
		}
		respond(w, 200, items)
	})
	mux.HandleFunc("POST /orders", func(w http.ResponseWriter, r *http.Request) {
		u, err := a.current(r)
		if err != nil {
			report(w, err)
			return
		}
		if u.Role != "employee" {
			report(w, fail(403, "Only employees create drafts"))
			return
		}
		var input struct {
			Number   string `json:"number"`
			Quantity int    `json:"quantity"`
			Price    string `json:"price"`
		}
		if err = decode(w, r, &input); err != nil {
			report(w, err)
			return
		}
		input.Number = strings.TrimSpace(input.Number)
		if len(input.Number) < 1 || len(input.Number) > 80 || input.Quantity < 1 || input.Quantity > 10000 {
			report(w, fail(400, "Order number and quantity 1–10000 are required"))
			return
		}
		cents, err := priceUnits(input.Price)
		if err != nil {
			report(w, err)
			return
		}
		o, err := scan(a.db.QueryRowContext(r.Context(), "INSERT INTO orders(number,owner_name,tenant,quantity,price_units) VALUES($1,$2,$3,$4,$5) ON CONFLICT(tenant,number) DO NOTHING RETURNING "+columns, input.Number, u.Name, u.Tenant, input.Quantity, cents))
		if errors.Is(err, sql.ErrNoRows) {
			report(w, fail(409, "Order number already exists"))
			return
		}
		if err != nil {
			report(w, err)
			return
		}
		respond(w, 201, o)
	})
	mux.HandleFunc("GET /orders/{id}", func(w http.ResponseWriter, r *http.Request) {
		u, err := a.current(r)
		if err != nil {
			report(w, err)
			return
		}
		id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			report(w, fail(400, "Invalid order id"))
			return
		}
		o, err := scan(a.db.QueryRowContext(r.Context(), "SELECT "+columns+" FROM orders WHERE id=$1", id))
		if errors.Is(err, sql.ErrNoRows) || err == nil && !canAccess(u, o) {
			report(w, fail(404, "Order not found"))
			return
		}
		if err != nil {
			report(w, err)
			return
		}
		respond(w, 200, o)
	})
	for _, action := range []string{"submit", "review"} {
		mux.HandleFunc("POST /orders/{id}/"+action, func(w http.ResponseWriter, r *http.Request) {
			u, err := a.current(r)
			if err != nil {
				report(w, err)
				return
			}
			id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
			if err != nil {
				report(w, fail(400, "Invalid order id"))
				return
			}
			approve := false
			if action == "review" {
				var input struct {
					Approve *bool `json:"approve"`
				}
				if err = decode(w, r, &input); err != nil {
					report(w, err)
					return
				}
				if input.Approve == nil {
					report(w, fail(400, "approve is required"))
					return
				}
				approve = *input.Approve
			}
			o, err := a.transition(r.Context(), u, id, action, approve, nil)
			if err != nil {
				report(w, err)
				return
			}
			respond(w, 200, o)
		})
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		if r.Method != "GET" {
			origin := r.Header.Get("Origin")
			allowed := os.Getenv("WEB_ORIGIN")
			if origin != "" && origin != allowed {
				report(w, fail(403, "Origin rejected"))
				return
			}
		}
		mux.ServeHTTP(w, r)
	})
}
func openDatabase(ctx context.Context) (*sql.DB, error) {
	db, err := sql.Open("pgx", os.Getenv("DATABASE_URL"))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(10)
	db.SetMaxIdleConns(5)
	db.SetConnMaxLifetime(30 * time.Minute)
	if err = db.PingContext(ctx); err != nil {
		db.Close()
		return nil, err
	}
	if _, err = db.ExecContext(ctx, schema); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}
func main() {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	db, err := openDatabase(ctx)
	cancel()
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	if password := os.Getenv("DEMO_PASSWORD"); password != "" {
		for _, u := range []user{{"alice", "A", "employee"}, {"bob", "A", "employee"}, {"manager", "A", "manager"}, {"mallory", "B", "manager"}} {
			encrypted, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
			if err != nil {
				log.Fatal(err)
			}
			if _, err = db.Exec("INSERT INTO app_users(name,tenant,role,password_hash) VALUES($1,$2,$3,$4) ON CONFLICT(name) DO NOTHING", u.Name, u.Tenant, u.Role, string(encrypted)); err != nil {
				log.Fatal(err)
			}
		}
	}
	address := os.Getenv("LISTEN_ADDR")
	if address == "" {
		address = "127.0.0.1:39141"
	}
	server := &http.Server{Addr: address, Handler: (&application{db}).handler(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 15 * time.Second, WriteTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second}
	stopped := make(chan os.Signal, 1)
	signal.Notify(stopped, os.Interrupt, syscall.SIGTERM)
	defer signal.Stop(stopped)
	go func() {
		<-stopped
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = server.Shutdown(ctx)
	}()
	fmt.Printf("Orders API listening on %s\n", address)
	if err = server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}
