-- 仕様：docs/銭湯ナビ_設計書.md の「テーブル設計」
-- uuid・timestamptz・date・time・jsonb は TEXT、boolean は INTEGER（0/1）

CREATE TABLE prefectures (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  name_kana TEXT NOT NULL,
  region TEXT,
  is_published INTEGER NOT NULL DEFAULT 0 CHECK (is_published IN (0,1))
);

CREATE TABLE unions (
  id TEXT PRIMARY KEY,
  prefecture_id INTEGER NOT NULL REFERENCES prefectures(id),
  name TEXT NOT NULL,
  url TEXT
);

CREATE TABLE owner_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  billing_contact TEXT
);

CREATE TABLE group_discount_tiers (
  min_stores INTEGER PRIMARY KEY CHECK (min_stores >= 2),
  discount_percent INTEGER NOT NULL CHECK (discount_percent BETWEEN 0 AND 100)
);

CREATE TABLE holidays (
  date TEXT PRIMARY KEY,
  name TEXT NOT NULL
);

CREATE TABLE service_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  launch_date TEXT NOT NULL,
  paid_start_date TEXT NOT NULL,
  monthly_price INTEGER NOT NULL DEFAULT 500 CHECK (monthly_price >= 0)
);

CREATE TABLE sento (
  id TEXT PRIMARY KEY,
  prefecture_id INTEGER NOT NULL REFERENCES prefectures(id),
  union_id TEXT REFERENCES unions(id),
  group_id TEXT REFERENCES owner_groups(id),
  name TEXT NOT NULL,
  name_kana TEXT NOT NULL,
  former_names TEXT,
  description TEXT,
  bath_note TEXT,
  municipality TEXT NOT NULL,
  address TEXT,
  postal_code TEXT,
  lat REAL,
  lng REAL,
  phone TEXT,
  established_year INTEGER,
  category TEXT NOT NULL DEFAULT 'sento' CHECK (category IN ('sento','super_sento')),
  operator_type TEXT NOT NULL DEFAULT 'private' CHECK (operator_type IN ('private','public')),
  hours_mode TEXT NOT NULL DEFAULT 'grouped' CHECK (hours_mode IN ('grouped','daily')),
  adult_price INTEGER,
  sauna_extra_fee INTEGER,
  closed_days TEXT,
  special_closure_note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('published','pending','closed')),
  hp_plan_status TEXT NOT NULL DEFAULT 'none' CHECK (hp_plan_status IN ('none','contracted')),
  owner_confirmed_at TEXT,
  theme_color TEXT NOT NULL DEFAULT 'beni' CHECK (theme_color IN ('beni','fuji','hinoki')),
  official_url TEXT,
  sns_url TEXT,
  data_source TEXT NOT NULL,
  last_verified_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  CHECK (status <> 'published' OR (lat IS NOT NULL AND lng IS NOT NULL AND adult_price IS NOT NULL))
);
CREATE INDEX idx_sento_latlng ON sento(lat, lng);
CREATE INDEX idx_sento_area ON sento(prefecture_id, municipality);

CREATE TABLE business_hours (
  sento_id TEXT NOT NULL REFERENCES sento(id) ON DELETE CASCADE,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 7),
  open_time TEXT,
  close_time TEXT,
  is_closed INTEGER NOT NULL DEFAULT 0 CHECK (is_closed IN (0,1)),
  PRIMARY KEY (sento_id, weekday)
);

CREATE TABLE sauna_facilities (
  sento_id TEXT NOT NULL REFERENCES sento(id) ON DELETE CASCADE,
  gender TEXT NOT NULL CHECK (gender IN ('male','female')),
  sauna_type TEXT NOT NULL CHECK (sauna_type IN ('hot','low','mist')),
  has_sauna INTEGER NOT NULL DEFAULT 0 CHECK (has_sauna IN (0,1)),
  temperature_c INTEGER,
  capacity INTEGER,
  extra_fee INTEGER,
  has_loyly INTEGER NOT NULL DEFAULT 0 CHECK (has_loyly IN (0,1)),
  loyly_schedule TEXT,
  PRIMARY KEY (sento_id, gender, sauna_type)
);

CREATE TABLE cold_bath_facilities (
  sento_id TEXT NOT NULL REFERENCES sento(id) ON DELETE CASCADE,
  gender TEXT NOT NULL CHECK (gender IN ('male','female')),
  has_cold_bath INTEGER NOT NULL DEFAULT 0 CHECK (has_cold_bath IN (0,1)),
  temperature_c INTEGER,
  water_source TEXT CHECK (water_source IN ('groundwater','chiller')),
  PRIMARY KEY (sento_id, gender)
);

CREATE TABLE price_plans (
  sento_id TEXT NOT NULL REFERENCES sento(id) ON DELETE CASCADE,
  plan_type TEXT NOT NULL CHECK (plan_type IN ('weekday','holiday','season')),
  adult INTEGER NOT NULL,
  child INTEGER,
  infant INTEGER,
  season_name TEXT,
  season_period TEXT,
  PRIMARY KEY (sento_id, plan_type)
);

CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  sento_id TEXT NOT NULL REFERENCES sento(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  caption TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  uploaded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_photos_sento ON photos(sento_id, sort_order);

CREATE TABLE events (
  id TEXT PRIMARY KEY,
  sento_id TEXT NOT NULL REFERENCES sento(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  event_date TEXT NOT NULL,
  event_end_date TEXT,
  start_time TEXT,
  end_time TEXT,
  category TEXT NOT NULL CHECK (category IN ('sauna','season','workshop','special')),
  fee_text TEXT,
  detail TEXT,
  reservation_required INTEGER NOT NULL DEFAULT 0 CHECK (reservation_required IN (0,1)),
  reservation_note TEXT,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','cancelled','hidden')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  CHECK (event_end_date IS NULL OR event_end_date >= event_date)
);
CREATE INDEX idx_events_sento_date ON events(sento_id, event_date);

CREATE TABLE notices (
  id TEXT PRIMARY KEY,
  sento_id TEXT NOT NULL REFERENCES sento(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT,
  is_pinned INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0,1)),
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','hidden')),
  published_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_notices_sento ON notices(sento_id, published_at);

CREATE TABLE page_daily_stats (
  sento_id TEXT NOT NULL REFERENCES sento(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  page_views INTEGER NOT NULL DEFAULT 0,
  tel_taps INTEGER NOT NULL DEFAULT 0,
  map_taps INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (sento_id, date)
);

CREATE TABLE temporary_closures (
  sento_id TEXT NOT NULL REFERENCES sento(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (sento_id, date)
);

CREATE TABLE amenities (
  sento_id TEXT PRIMARY KEY REFERENCES sento(id) ON DELETE CASCADE,
  has_rest_area INTEGER CHECK (has_rest_area IN (0,1)),
  rest_area_type TEXT,
  rest_area_capacity INTEGER,
  totonoi_chair_count INTEGER,
  has_food_corner INTEGER CHECK (has_food_corner IN (0,1)),
  has_vending_machine INTEGER CHECK (has_vending_machine IN (0,1)),
  has_massage_chair INTEGER CHECK (has_massage_chair IN (0,1)),
  has_cut_salon INTEGER CHECK (has_cut_salon IN (0,1)),
  cut_salon_price_from INTEGER,
  has_nail_salon INTEGER CHECK (has_nail_salon IN (0,1)),
  nail_salon_price_from INTEGER,
  has_massage_service INTEGER CHECK (has_massage_service IN (0,1)),
  massage_price_from INTEGER,
  has_tv_manga_corner INTEGER CHECK (has_tv_manga_corner IN (0,1)),
  has_coin_laundry INTEGER CHECK (has_coin_laundry IN (0,1)),
  other_facility_1_name TEXT,
  other_facility_1_fee INTEGER,
  other_facility_2_name TEXT,
  other_facility_2_fee INTEGER,
  CHECK (other_facility_1_fee IS NULL OR other_facility_1_name IS NOT NULL),
  CHECK (other_facility_2_fee IS NULL OR other_facility_2_name IS NOT NULL)
);

CREATE TABLE parking (
  sento_id TEXT PRIMARY KEY REFERENCES sento(id) ON DELETE CASCADE,
  has_parking INTEGER CHECK (has_parking IN (0,1)),
  capacity INTEGER,
  fee_type TEXT CHECK (fee_type IN ('free','paid')),
  fee_amount TEXT,
  roof_type TEXT CHECK (roof_type IN ('covered','uncovered','partial')),
  has_bicycle_parking INTEGER CHECK (has_bicycle_parking IN (0,1)),
  bicycle_capacity INTEGER,
  nearest_station TEXT,
  walk_minutes_from_station INTEGER
);

CREATE TABLE rental_amenities (
  sento_id TEXT PRIMARY KEY REFERENCES sento(id) ON DELETE CASCADE,
  towel_rental INTEGER CHECK (towel_rental IN (0,1)),
  towel_rental_fee INTEGER,
  shampoo_provided INTEGER CHECK (shampoo_provided IN (0,1)),
  dryer_type TEXT CHECK (dryer_type IN ('free','paid','none')),
  locker_type TEXT,
  has_baby_bed INTEGER CHECK (has_baby_bed IN (0,1))
);

CREATE TABLE accessibility (
  sento_id TEXT PRIMARY KEY REFERENCES sento(id) ON DELETE CASCADE,
  wheelchair_accessible INTEGER CHECK (wheelchair_accessible IN (0,1)),
  accessibility_note TEXT,
  stroller_allowed INTEGER CHECK (stroller_allowed IN (0,1)),
  tattoo_policy TEXT CHECK (tattoo_policy IN ('allowed','not_allowed','consult')),
  foreign_language_support INTEGER CHECK (foreign_language_support IN (0,1)),
  foreign_language_note TEXT
);

CREATE TABLE payment_info (
  sento_id TEXT PRIMARY KEY REFERENCES sento(id) ON DELETE CASCADE,
  credit_card_accepted INTEGER CHECK (credit_card_accepted IN (0,1)),
  discount_ticket_available INTEGER CHECK (discount_ticket_available IN (0,1)),
  discount_note TEXT
);

CREATE TABLE onsen_detail (
  sento_id TEXT PRIMARY KEY REFERENCES sento(id) ON DELETE CASCADE,
  source_name TEXT,
  quality TEXT
);

CREATE TABLE bath_types (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE sento_bath_types (
  sento_id TEXT NOT NULL REFERENCES sento(id) ON DELETE CASCADE,
  bath_type_id INTEGER NOT NULL REFERENCES bath_types(id),
  PRIMARY KEY (sento_id, bath_type_id)
);

CREATE TABLE payment_methods (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

CREATE TABLE sento_payment_methods (
  sento_id TEXT NOT NULL REFERENCES sento(id) ON DELETE CASCADE,
  payment_method_id INTEGER NOT NULL REFERENCES payment_methods(id),
  PRIMARY KEY (sento_id, payment_method_id)
);

CREATE TABLE owner_accounts (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('owner','group_owner','staff','admin')),
  sento_id TEXT REFERENCES sento(id),
  group_id TEXT REFERENCES owner_groups(id),
  display_name TEXT,
  last_login_at TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  CHECK ((role = 'owner' AND sento_id IS NOT NULL AND group_id IS NULL) OR (role = 'group_owner' AND group_id IS NOT NULL AND sento_id IS NULL) OR (role IN ('staff','admin') AND sento_id IS NULL AND group_id IS NULL))
);

CREATE TABLE contracts (
  id TEXT PRIMARY KEY,
  sento_id TEXT NOT NULL REFERENCES sento(id),
  plan TEXT NOT NULL CHECK (plan IN ('basic')),
  status TEXT NOT NULL CHECK (status IN ('active','past_due','canceled')),
  monthly_price INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  canceled_at TEXT,
  next_billing_date TEXT,
  cancel_scheduled_date TEXT,
  payment_customer_id TEXT
);
CREATE UNIQUE INDEX idx_contracts_active ON contracts(sento_id) WHERE status = 'active';

CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  group_id TEXT REFERENCES owner_groups(id),
  sento_id TEXT REFERENCES sento(id),
  billing_month TEXT NOT NULL,
  store_count INTEGER NOT NULL,
  discount_percent INTEGER NOT NULL,
  subtotal INTEGER NOT NULL,
  total INTEGER NOT NULL,
  status TEXT CHECK (status IN ('draft','issued','paid','failed')),
  issued_at TEXT,
  CHECK ((group_id IS NULL) <> (sento_id IS NULL))
);

CREATE TABLE owner_claims (
  id TEXT PRIMARY KEY,
  sento_id TEXT NOT NULL REFERENCES sento(id),
  applicant_name TEXT NOT NULL,
  applicant_phone TEXT NOT NULL,
  evidence_url TEXT,
  applicant_role TEXT,
  reject_reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reviewed_by TEXT REFERENCES owner_accounts(id),
  reviewed_at TEXT,
  created_account_id TEXT REFERENCES owner_accounts(id),
  CHECK (status <> 'rejected' OR reject_reason IS NOT NULL)
);

CREATE TABLE update_logs (
  id TEXT PRIMARY KEY,
  sento_id TEXT NOT NULL REFERENCES sento(id),
  kind TEXT NOT NULL CHECK (kind IN ('basic','hours','price','facility','photo','notice','event','contract')),
  summary TEXT NOT NULL,
  actor_type TEXT CHECK (actor_type IN ('owner','staff','import')),
  actor_id TEXT REFERENCES owner_accounts(id),
  before_value TEXT,
  after_value TEXT,
  status TEXT NOT NULL DEFAULT 'applied' CHECK (status IN ('applied','reverted')),
  needs_review INTEGER NOT NULL DEFAULT 0 CHECK (needs_review IN (0,1)),
  reviewed_by TEXT REFERENCES owner_accounts(id),
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_update_logs_sento ON update_logs(sento_id, created_at);
CREATE INDEX idx_update_logs_created ON update_logs(created_at DESC);

CREATE TABLE sms_codes (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_sms_codes_phone ON sms_codes(phone, created_at);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES owner_accounts(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
