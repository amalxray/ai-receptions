import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('clinic customer acquisition flow', () => {
  it('offers trial and demo-request paths from the demo page', () => {
    const page = read('app/demo/page.tsx');
    expect(page).toContain('href="/register"');
    expect(page).toContain('/?source=demo&utm_content=clinic-owner#founding');
    expect(page).toContain('ابدأ تجربة عيادتك');
    expect(page).toContain('اطلب عرضاً توضيحياً');
  });

  it('links the solutions hub to the commercial demo', () => {
    const page = read('app/solutions/page.tsx');
    expect(page).toContain('href="/demo?source=buyer_intent&utm_content=solutions-overview"');
    expect(page).toContain('شاهد العرض التجريبي');
  });

  it('states confirmed booking and 24/7 receptionist facts without phone-call claims', () => {
    const page = read('app/demo/page.tsx');
    expect(page).toContain('على مدار الساعة');
    expect(page).toContain('منع تعارض');
    expect(page).toContain('لا يمثل الاستقبال الذكي استقبالاً هاتفياً');
  });
});
