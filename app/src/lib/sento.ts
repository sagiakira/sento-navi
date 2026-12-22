// 公開ページに必要なデータを D1 から読む
import { addDays, type HoursRow } from './hours';

export type Row = Record<string, string | number | null>;
export type Sento = {
  id: string; name: string; description: string | null; bath_note: string | null; address: string | null; lat: number | null; lng: number | null;
  phone: string | null; category: 'sento' | 'super_sento'; closed_days: string | null; status: 'published' | 'pending' | 'closed';
  owner_confirmed_at: string | null; union_id: string | null; theme_color: 'beni' | 'fuji' | 'hinoki'; hours_mode: 'grouped' | 'daily';
};
export type EventRow = {
  id: string; title: string; event_date: string; event_end_date: string | null; start_time: string | null; end_time: string | null;
  category: 'sauna' | 'season' | 'workshop' | 'special'; fee_text: string | null; detail: string | null;
  reservation_required: number; reservation_note: string | null; status: 'published' | 'cancelled';
};

export async function loadSento(db: D1Database, id: string, today: string) {
  const all = async <T = Row>(sql: string, ...args: (string | number)[]) =>
    (await db.prepare(sql).bind(...args).all<T>()).results;
  const one = async <T = Row>(sql: string, ...args: (string | number)[]) => (await all<T>(sql, ...args))[0] ?? null;

  const sento = await one<Sento>(`SELECT * FROM sento WHERE id = ? AND status IN ('published','closed')`, id);
  if (!sento) return null;
  const of = <T = Row>(table: string) => all<T>(`SELECT * FROM ${table} WHERE sento_id = ?`, id);

  const [hours, saunas, colds, prices, amenities, parking, rental, access, payment, onsen, baths, methods, holidays, closures, settings, contract] =
    await Promise.all([
      of<HoursRow>('business_hours'),
      of('sauna_facilities'),
      of('cold_bath_facilities'),
      of('price_plans'),
      of('amenities'),
      of('parking'),
      of('rental_amenities'),
      of('accessibility'),
      of('payment_info'),
      of('onsen_detail'),
      all<{ name: string }>('SELECT b.name FROM sento_bath_types s JOIN bath_types b ON b.id = s.bath_type_id WHERE s.sento_id = ? ORDER BY b.id', id),
      all<{ name: string }>('SELECT p.name FROM sento_payment_methods s JOIN payment_methods p ON p.id = s.payment_method_id WHERE s.sento_id = ? ORDER BY p.id', id),
      all<{ date: string; name: string }>('SELECT date, name FROM holidays'),
      all<{ date: string }>('SELECT date FROM temporary_closures WHERE sento_id = ? AND date >= ? ORDER BY date', id, addDays(today, -1)),
      one<{ paid_start_date: string }>('SELECT paid_start_date FROM service_settings WHERE id = 1'),
      one(`SELECT 1 AS active FROM contracts WHERE sento_id = ? AND status = 'active'`, id),
    ]);

  // 2年目以降で有効な契約がない店舗は、基本の掲載だけにする
  const limited = !!settings && today >= settings.paid_start_date && !contract;
  const union = sento.union_id ? await one<{ name: string; url: string | null }>(`SELECT name, url FROM unions WHERE id = ? AND partnership = 'agreed'`, sento.union_id) : null;
  const photos = limited ? [] : await all<{ id: string; url: string; caption: string | null }>(
    'SELECT id, url, caption FROM photos WHERE sento_id = ? ORDER BY sort_order, uploaded_at LIMIT 8', id);
  const notices = limited ? [] : await all<{ id: string; title: string; body: string | null; is_pinned: number; published_at: string }>(
    `SELECT id, title, body, is_pinned, published_at FROM notices WHERE sento_id = ? AND status = 'published' ORDER BY is_pinned DESC, published_at DESC`, id);
  const events = limited ? [] : await all<EventRow>(
    `SELECT * FROM events WHERE sento_id = ? AND status IN ('published','cancelled') ORDER BY event_date, start_time, id`, id);

  return {
    sento, union, limited, hours, saunas, colds, prices, photos, notices, events,
    amenities: amenities[0] ?? null, parking: parking[0] ?? null, rental: rental[0] ?? null,
    access: access[0] ?? null, payment: payment[0] ?? null, onsen: onsen[0] ?? null,
    baths: baths.map((b) => b.name), methods: methods.map((m) => m.name),
    holidays: new Map(holidays.map((h) => [h.date, h.name])),
    closures: closures.map((c) => c.date),
  };
}
export type SentoData = NonNullable<Awaited<ReturnType<typeof loadSento>>>;
