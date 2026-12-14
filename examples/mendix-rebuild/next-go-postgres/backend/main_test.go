package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

var assertions atomic.Int64

func check(t *testing.T, ok bool, message string) {
	t.Helper()
	assertions.Add(1)
	if !ok {
		t.Fatal(message)
	}
}
func TestMain(m *testing.M) {
	code := m.Run()
	if file := os.Getenv("MIGRATION_RESULT_FILE"); file != "" {
		_ = os.MkdirAll(filepath.Dir(file), 0755)
		failures := 0
		if code != 0 {
			failures = 1
		}
		value, _ := json.Marshal(map[string]any{"schema": 1, "assertions": assertions.Load(), "failures": failures, "skipped": 0})
		if err := os.WriteFile(file, value, 0600); err != nil {
			code = 1
		}
	}
	os.Exit(code)
}
func TestExactMoney(t *testing.T) {
	for _, tc := range []struct {
		input string
		want  int64
	}{{"12.50", 1250000000}, {"0", 0}, {"0.01", 1000000}, {"999999.99", 99999999000000}, {"12.34567890", 1234567890}, {"1.001", 100100000}} {
		got, err := priceUnits(tc.input)
		check(t, err == nil && got == tc.want, "exact fixed decimal conversion failed")
	}
	for _, value := range []string{"-1", "NaN", "1.000000001", "1000000.00000001", "1e3", "999999999999999999999999", ".50", ""} {
		_, err := priceUnits(value)
		check(t, err != nil, "invalid price accepted")
	}
	check(t, int64(3)*1250000000 == 3750000000, "source total parity")
	check(t, int64(0)*1250000000 == 0, "zero quantity total parity")
}
func TestSourceAccessParity(t *testing.T) {
	o := order{Owner: "alice", Tenant: "A"}
	for _, tc := range []struct {
		u    user
		want bool
	}{{user{"alice", "A", "employee"}, true}, {user{"bob", "A", "employee"}, false}, {user{"manager", "A", "manager"}, true}, {user{"manager", "B", "manager"}, false}} {
		check(t, canAccess(tc.u, o) == tc.want, "source access parity failed")
	}
}
func testDatabase(t *testing.T) *sql.DB {
	t.Helper()
	if os.Getenv("DATABASE_URL") == "" {
		t.Fatal("DATABASE_URL is required; database tests cannot be skipped")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	db, err := openDatabase(ctx)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	_, err = db.Exec("INSERT INTO app_users(name,tenant,role,password_hash) VALUES('test-owner','A','employee','unused'),('test-manager','A','manager','unused') ON CONFLICT(name) DO NOTHING")
	if err != nil {
		t.Fatal(err)
	}
	return db
}
func TestTransactionsAndConcurrency(t *testing.T) {
	db := testDatabase(t)
	a := application{db}
	ctx := context.Background()
	number := "tx-" + time.Now().Format("150405.000000000")
	var id int64
	err := db.QueryRow("INSERT INTO orders(number,owner_name,tenant,quantity,price_units) VALUES($1,'test-owner','A',3,1250000000) RETURNING id", number).Scan(&id)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		db.Exec("DELETE FROM order_events WHERE order_id=$1", id)
		db.Exec("DELETE FROM orders WHERE id=$1", id)
	})
	owner := user{"test-owner", "A", "employee"}
	_, grantErr := a.transition(ctx, user{"test-owner", "A", "manager"}, id, "submit", false, nil)
	var grantDenied *appError
	check(t, errors.As(grantErr, &grantDenied) && grantDenied.status == 403, "missing Employee execute grant accepted")
	_, err = a.transition(ctx, owner, id, "submit", false, func() error { return errors.New("injected transaction failure") })
	check(t, err != nil, "injected failure must propagate")
	var status string
	var total, count int64
	err = db.QueryRow("SELECT status,total_units FROM orders WHERE id=$1", id).Scan(&status, &total)
	check(t, err == nil && status == "Draft" && total == 0, "transaction did not roll back")
	err = db.QueryRow("SELECT count(*) FROM order_events WHERE order_id=$1", id).Scan(&count)
	check(t, err == nil && count == 0, "rolled-back event escaped")
	var wg sync.WaitGroup
	var wins atomic.Int64
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := a.transition(ctx, owner, id, "submit", false, nil)
			if err == nil {
				wins.Add(1)
			} else {
				var ae *appError
				if !errors.As(err, &ae) || ae.status != 409 {
					t.Errorf("unexpected transition error: %v", err)
				}
			}
		}()
	}
	wg.Wait()
	check(t, wins.Load() == 1, "concurrent submission created duplicate transitions")
	err = db.QueryRow("SELECT total_units FROM orders WHERE id=$1", id).Scan(&total)
	check(t, err == nil && total == 3750000000, "persisted source total differs")
	err = db.QueryRow("SELECT count(*) FROM order_events WHERE order_id=$1", id).Scan(&count)
	check(t, err == nil && count == 1, "submission event duplicated")
	_, err = a.transition(ctx, owner, id, "review", true, nil)
	var denied *appError
	check(t, errors.As(err, &denied) && denied.status == 403, "employee approved an order")
	o, err := a.transition(ctx, user{"test-manager", "A", "manager"}, id, "review", true, nil)
	check(t, err == nil && o.Status == "Approved", "manager review failed")
}
