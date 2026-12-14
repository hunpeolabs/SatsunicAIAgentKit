"""Independent source-driven Lackluster Video migration control."""
import json
import os
import re
from contextlib import asynccontextmanager
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP, localcontext
from pathlib import Path
from typing import Any, Literal

import httpx
import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from fastapi import Body, FastAPI, HTTPException, Query
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

DATABASE_URL = os.getenv('DATABASE_URL', 'postgresql://video_benchmark@127.0.0.1:55436/video_benchmark')
DB_SCHEMA = os.getenv('DB_SCHEMA', 'control_lackluster')
if not re.fullmatch(r'control_[a-z0-9_]+', DB_SCHEMA):
    raise RuntimeError('Only control_* schemas are allowed')
EMAIL_PATTERN = re.compile(json.loads(Path(__file__).with_name('email_pattern.json').read_text())['pattern'])
TMDB_URL = os.getenv('TMDB_BASE_URL', 'https://api.themoviedb.org/3').rstrip('/')
TMDB_KEY = os.getenv('TMDB_API_KEY', '')
TMDB_MODE = os.getenv('TMDB_MODE', 'live')


def db():
    conn = psycopg.connect(DATABASE_URL, row_factory=dict_row, client_encoding='utf8')
    conn.execute(sql.SQL('SET search_path TO {}, public').format(sql.Identifier(DB_SCHEMA)))
    return conn


def migrate():
    with psycopg.connect(DATABASE_URL, client_encoding='utf8') as conn:
        conn.execute(sql.SQL('CREATE SCHEMA IF NOT EXISTS {}').format(sql.Identifier(DB_SCHEMA)))
        conn.execute(sql.SQL('SET search_path TO {}, public').format(sql.Identifier(DB_SCHEMA)))
        conn.execute(Path(__file__).with_name('schema.sql').read_text())


@asynccontextmanager
async def lifespan(app):
    migrate()
    yield


app = FastAPI(title='Lackluster Video', version='1.0.0', lifespan=lifespan)


class Input(BaseModel):
    model_config = ConfigDict(extra='ignore')


class PhoneDraft(Input):
    phone_number: str = Field(default='', max_length=200)
    phone_number_type: Literal['Home', 'Work', 'Cell'] | None = None


class Member(Input):
    first_name: str = Field(default='', max_length=200)
    last_name: str = Field(default='', max_length=200)
    email: str = Field(default='', max_length=200)
    rating: Literal['Platinum', 'Gold', 'Silver', 'Sketchy'] | None = None
    birthday: date | None = None
    active: bool = True
    phones: list[PhoneDraft] = Field(default_factory=list)


class Phone(Input):
    phone_number: str = Field(default='', max_length=200)
    phone_number_type: Literal['Home', 'Work', 'Cell'] | None = None
    member_id: int | None = None


class Movie(Input):
    title: str = Field(default='', max_length=200)
    description: str = Field(default='', max_length=1000)
    rating: Decimal = Decimal(0)
    release_date: datetime | None = None


class Rental(Input):
    rented_date: datetime | None = None
    due_date: datetime | None = None
    movie_id: int | None = None
    member_id: int | None = None


class Fee(Input):
    rental_fee: Decimal = Decimal(0)
    late_fee: Decimal = Decimal(0)
    total_amount_due: Decimal = Decimal(0)
    discount: Decimal = Decimal(0)
    member_id: int | None = None
    rental_id: int | None = None


class Configuration(Input):
    member_minimum_age: int = Field(ge=-2147483648, le=2147483647)


class ImportRequest(Input):
    movie_name: str = Field(default='', max_length=200)


MODELS = {'members': Member, 'phones': Phone, 'movies': Movie, 'rentals': Rental, 'fees': Fee}
FIELDS = {key: [field for field in model.model_fields if field != 'phones'] for key, model in MODELS.items()}
SEARCH = {'members': ['id', 'first_name', 'last_name', 'full_name', 'active'],
          'movies': ['title', 'description', 'rating', 'release_date'],
          'rentals': ['rented_date', 'due_date'],
          'fees': ['rental_fee', 'late_fee', 'total_amount_due', 'discount'],
          'phones': ['phone_number', 'phone_number_type', 'member_id']}
REFERENCES = {'member_id': 'members', 'movie_id': 'movies', 'rental_id': 'rentals'}


def wire(value):
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, dict):
        return {k: wire(v) for k, v in value.items()}
    if isinstance(value, list):
        return [wire(v) for v in value]
    return value


def invalid(errors):
    raise HTTPException(status_code=422, detail={'message': 'Please check the highlighted fields.', 'errors': errors})


@app.exception_handler(RequestValidationError)
async def input_error(request, exc):
    errors = {str(x['loc'][-1]): x['msg'] for x in exc.errors()}
    return JSONResponse(status_code=422, content={'detail': {'message': 'Please check the highlighted fields.', 'errors': errors}})


@app.exception_handler(psycopg.Error)
async def database_error(request, exc):
    return JSONResponse(status_code=409, content={'detail': {'message': 'The record could not be saved. Refresh and try again.'}})


def contains_pattern(value):
    # Use an explicit escape character so backslash itself remains literal.
    escaped = str(value).replace('!', '!!').replace('%', '!%').replace('_', '!_')
    return '%' + escaped + '%'


def check_kind(kind):
    if kind not in MODELS:
        raise HTTPException(404, 'Unknown collection')


def get_one(conn, kind, record_id):
    row = conn.execute(sql.SQL('SELECT * FROM {} WHERE id=%s').format(sql.Identifier(kind)), (record_id,)).fetchone()
    if row is None:
        raise HTTPException(404, 'Record not found')
    return row


def validate(conn, kind, values):
    errors = {}
    if kind == 'members':
        for field in ['first_name', 'last_name', 'email']:
            if not values[field].strip():
                errors[field] = '*Required'
        if values['email'].strip() and EMAIL_PATTERN.fullmatch(values['email']) is None:
            errors['email'] = '*Valid Email Required'
        if values['rating'] is None:
            errors['rating'] = '*Required'
        birthday = values['birthday']
        if birthday is None:
            errors['birthday'] = '*Required'
        else:
            now = datetime.now(timezone.utc).date()
            years = now.year - birthday.year - ((now.month, now.day) < (birthday.month, birthday.day))
            age = conn.execute('SELECT member_minimum_age FROM configuration WHERE id=1').fetchone()['member_minimum_age']
            if years < age:
                errors['birthday'] = '*Member does not meet minimum age requirement'
        values['full_name'] = values['first_name'] + ' ' + values['last_name']
        if len(values['full_name']) > 200:
            errors['full_name'] = 'Full name must be at most 200 characters'
    # Phone custom validation is deliberately not called: its source page uses plain Save.
    for field, table in REFERENCES.items():
        if field in values and values[field] is not None:
            exists = conn.execute(sql.SQL('SELECT id FROM {} WHERE id=%s').format(sql.Identifier(table)), (values[field],)).fetchone()
            if not exists:
                errors[field] = 'The selected record no longer exists'
    for field, value in values.items():
        if isinstance(value, Decimal):
            if not value.is_finite():
                errors[field] = 'Enter a finite decimal number'
            else:
                try:
                    with localcontext() as context:
                        context.prec = 40
                        rounded = value.quantize(Decimal('0.00000001'), rounding=ROUND_HALF_UP)
                    if abs(rounded) >= Decimal('100000000000000000000'):
                        raise InvalidOperation()
                    values[field] = rounded
                except InvalidOperation:
                    errors[field] = 'Decimal must fit 20 whole and 8 fractional digits'
    if errors:
        invalid(errors)
    return values


def insert(conn, kind, values):
    cols = list(values)
    query = sql.SQL('INSERT INTO {} ({}) VALUES ({}) RETURNING *').format(
        sql.Identifier(kind), sql.SQL(',').join(map(sql.Identifier, cols)), sql.SQL(',').join(sql.Placeholder() for _ in cols))
    return conn.execute(query, [values[x] for x in cols]).fetchone()


@app.get('/api/health')
def health():
    with db() as conn:
        conn.execute('SELECT 1')
        return {'status': 'ok', 'database': 'PostgreSQL', 'schema': DB_SCHEMA, 'tmdb_mode': TMDB_MODE}


@app.get('/api/configuration')
def configuration():
    with db() as conn:
        return conn.execute('SELECT * FROM configuration WHERE id=1').fetchone()


@app.put('/api/configuration')
def configuration_save(value: Configuration):
    with db() as conn:
        return conn.execute('UPDATE configuration SET member_minimum_age=%s WHERE id=1 RETURNING *', (value.member_minimum_age,)).fetchone()


@app.get('/api/summary')
def summary():
    with db() as conn:
        return {kind: conn.execute(sql.SQL('SELECT count(*) n FROM {}').format(sql.Identifier(kind))).fetchone()['n'] for kind in MODELS}


@app.post('/api/movies/import')
def import_movies(value: ImportRequest):
    if not value.movie_name.strip():
        invalid({'movie_name': 'Required'})
    if not TMDB_KEY:
        raise HTTPException(503, {'message': 'There was an error with connecting to The MovieDB', 'code': 'TMDB_KEY_MISSING'})
    try:
        response = httpx.get(TMDB_URL + '/search/movie', params={'api_key': TMDB_KEY, 'query': value.movie_name}, timeout=300)
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, dict) or not isinstance(data.get('results', []), list):
            raise ValueError('Invalid MovieDB response')
        results = data.get('results', [])
        if not data.get('total_results', 0) or not results:
            return {'added': 0, 'duplicates': 0, 'outcome': 'no_results', 'message': f'No results were found matching this criteria of "{value.movie_name}" Please try another Movie Name', 'provider_mode': TMDB_MODE}
        added, duplicates = [], 0
        with db() as conn:
            # Serialize imports to preserve source title deduplication during concurrent requests.
            conn.execute('SELECT pg_advisory_xact_lock(hashtext(%s))', (DB_SCHEMA + '.movie_import',))
            # The source builds a list before committing: only titles already in
            # the database are excluded. Repeated new titles within this batch survive.
            titles = [item.get('title') or '' for item in results if isinstance(item, dict)]
            existing_titles = {row['title'] for row in conn.execute('SELECT title FROM movies WHERE title=ANY(%s)', (titles,)).fetchall()}
            pending = []
            for result in results:
                if not isinstance(result, dict):
                    raise ValueError('Invalid movie item')
                title = result.get('title') or ''
                if title in existing_titles:
                    duplicates += 1
                    continue
                # ReleaseDate is intentionally not assigned by the original microflow.
                movie = Movie(title=title, description=result.get('overview') or '', rating=Decimal(str(result.get('vote_average') or 0)))
                values = validate(conn, 'movies', movie.model_dump())
                pending.append(values)
            added = [insert(conn, 'movies', values) for values in pending]
        count = len(added)
        message = f'Good job! {count} movies were added to your database!' if count else '0 Movies were added to your database likely due to duplicate records.'
        return {'added': count, 'duplicates': duplicates, 'outcome': 'added' if count else 'duplicates', 'items': wire(added), 'message': message, 'provider_mode': TMDB_MODE}
    except (httpx.HTTPError, ValueError, TypeError, KeyError) as exc:
        raise HTTPException(502, {'message': 'There was an error with connecting to The MovieDB', 'code': 'TMDB_CONNECTION_ERROR'}) from exc


@app.post('/api/movies/bulk-delete')
def bulk_delete(ids: list[int] = Body()):
    with db() as conn:
        rows = conn.execute('DELETE FROM movies WHERE id=ANY(%s) RETURNING id', (ids,)).fetchall()
        return {'deleted': len(rows)}


@app.get('/api/{kind}')
def list_records(kind: str, q: str = '', filters: str = '{}', sort: str = 'id', descending: bool = False,
                 limit: int = Query(default=100, ge=1, le=1000), offset: int = Query(default=0, ge=0)):
    check_kind(kind)
    try:
        fs = json.loads(filters)
        if not isinstance(fs, dict):
            raise ValueError()
    except (ValueError, TypeError):
        raise HTTPException(422, 'filters must be a JSON object')
    columns = ['id'] + FIELDS[kind] + (['full_name', 'created_at', 'updated_at'] if kind == 'members' else [])
    if sort not in columns:
        raise HTTPException(422, 'Invalid sort field')
    clauses, params = [], []
    if q:
        clauses.append(sql.SQL('(') + sql.SQL(' OR ').join(sql.SQL("CAST({} AS text) ILIKE %s ESCAPE '!'").format(sql.Identifier(field)) for field in SEARCH[kind]) + sql.SQL(')'))
        params.extend([contains_pattern(q)] * len(SEARCH[kind]))
    for field, value in fs.items():
        if field not in columns:
            raise HTTPException(422, 'Invalid filter field')
        if value is not None and str(value) != '':
            if field in ['first_name', 'last_name', 'full_name', 'title', 'description', 'email', 'phone_number']:
                clauses.append(sql.SQL("{} ILIKE %s ESCAPE '!'").format(sql.Identifier(field)))
                params.append(contains_pattern(value))
            elif field in ['rating', 'rental_fee', 'late_fee', 'total_amount_due', 'discount'] and not (kind == 'members' and field == 'rating'):
                try:
                    decimal = Decimal(str(value))
                    if not decimal.is_finite():
                        raise ValueError()
                except (InvalidOperation, ValueError):
                    raise HTTPException(422, 'Invalid decimal filter')
                clauses.append(sql.SQL('{} = %s').format(sql.Identifier(field)))
                params.append(decimal)
            else:
                clauses.append(sql.SQL('CAST({} AS text) = %s').format(sql.Identifier(field)))
                params.append(str(value).lower() if isinstance(value, bool) else str(value))
    where = sql.SQL(' WHERE ') + sql.SQL(' AND ').join(clauses) if clauses else sql.SQL('')
    with db() as conn:
        total = conn.execute(sql.SQL('SELECT count(*) n FROM {}').format(sql.Identifier(kind)) + where, params).fetchone()['n']
        query = sql.SQL('SELECT * FROM {}').format(sql.Identifier(kind)) + where + sql.SQL(' ORDER BY {} {} LIMIT %s OFFSET %s').format(sql.Identifier(sort), sql.SQL('DESC' if descending else 'ASC'))
        rows = conn.execute(query, params + [limit, offset]).fetchall()
        return {'items': wire(rows), 'total': total, 'limit': limit, 'offset': offset}


@app.get('/api/{kind}/{record_id}')
def read_record(kind: str, record_id: int):
    check_kind(kind)
    with db() as conn:
        return wire(get_one(conn, kind, record_id))


def create_endpoint(kind, model):
    def endpoint(value: model):
        with db() as conn:
            values = value.model_dump()
            drafts = values.pop('phones', []) if kind == 'members' else []
            values = validate(conn, kind, values)
            row = insert(conn, kind, values)
            if kind == 'members' and drafts:
                row['phones'] = [insert(conn, 'phones', {**draft, 'member_id': row['id']}) for draft in drafts]
            return wire(row)
    return endpoint


def update_endpoint(kind, model):
    def endpoint(record_id: int, value: model):
        with db() as conn:
            get_one(conn, kind, record_id)
            values = value.model_dump()
            if kind == 'members':
                values.pop('phones', None)
            values = validate(conn, kind, values)
            assignments = sql.SQL(',').join(sql.SQL('{}=%s').format(sql.Identifier(field)) for field in values)
            if kind == 'members':
                assignments += sql.SQL(', updated_at=now()')
            query = sql.SQL('UPDATE {} SET ').format(sql.Identifier(kind)) + assignments + sql.SQL(' WHERE id=%s RETURNING *')
            return wire(conn.execute(query, list(values.values()) + [record_id]).fetchone())
    return endpoint


for kind, model in MODELS.items():
    app.add_api_route('/api/' + kind, create_endpoint(kind, model), methods=['POST'], status_code=201, name='create_' + kind)
    app.add_api_route('/api/' + kind + '/{record_id}', update_endpoint(kind, model), methods=['PUT'], name='update_' + kind)


@app.delete('/api/{kind}/{record_id}')
def delete_record(kind: str, record_id: int):
    check_kind(kind)
    with db() as conn:
        get_one(conn, kind, record_id)
        conn.execute(sql.SQL('DELETE FROM {} WHERE id=%s').format(sql.Identifier(kind)), (record_id,))
        return {'deleted': record_id}
