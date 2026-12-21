import { describe, expect, it } from 'vitest';
import app from '../src/index';
import { asD1, createDb } from './d1';

describe('GET /', () => {
  it('47都道府県を出し、掲載のない県は準備中にする', async () => {
    const res = await app.request('/', {}, { DB: asD1(createDb()) });
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html.match(/<li>/g)).toHaveLength(47);
    expect(html).toContain('神奈川県<small>0軒</small>');
    expect(html).toContain('東京都<small>準備中</small>');
  });
});
