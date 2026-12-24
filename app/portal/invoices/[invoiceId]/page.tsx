'use client';

import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { loadStripe } from '@stripe/stripe-js';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';

const stripePromise = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
  ? loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY)
  : null;

type InvoiceDetail = {
  invoice_id: string;
  invoice_number: string;
  status: string;
  issued_at: string | null;
  due_at: string | null;
  currency: string | null;
  total: number;
  paid: number;
  balance: number;
  items: Array<{ description: string | null; quantity: number; unit_price: number; line_total: number }>;
};

type PaymentFormProps = {
  onComplete: (status: string) => void;
};

function PaymentForm({ onComplete }: PaymentFormProps) {
  const stripe = useStripe();
  const elements = useElements();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!stripe || !elements) return;

    setLoading(true);
    setError(null);
    try {
      const result = await stripe.confirmPayment({
        elements,
        confirmParams: { return_url: window.location.href },
        redirect: 'if_required',
      });

      if (result.error) {
        setError(result.error.message ?? 'تعذر تأكيد الدفع. تحقق من بيانات الدفع وحاول مرة أخرى.');
        setLoading(false);
        return;
      }

      onComplete(result.paymentIntent.status);
    } catch {
      setError('تعذر الاتصال بخدمة الدفع. تحقق من اتصالك وحاول مرة أخرى.');
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 16, marginTop: 16 }}>
      <PaymentElement />
      {error && <p role="alert" style={{ color: '#b91c1c', margin: 0 }}>{error}</p>}
      <button
        type="submit"
        disabled={!stripe || loading}
        style={{
          border: 0,
          borderRadius: 6,
          background: !stripe || loading ? '#94a3b8' : '#0f766e',
          color: '#fff',
          cursor: !stripe || loading ? 'wait' : 'pointer',
          padding: '10px 16px',
        }}
      >
        {loading ? 'جارٍ تأكيد الدفع…' : 'تأكيد الدفع'}
      </button>
    </form>
  );
}

export default function PortalInvoiceDetailPage({ params }: { params: { invoiceId: string } }) {
  const [invoice, setInvoice] = useState<InvoiceDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [paymentStarting, setPaymentStarting] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<'processing' | 'succeeded' | null>(null);
  const [clientSecret, setClientSecret] = useState<string | null>(null);

  const refreshInvoice = useCallback(async () => {
    const res = await fetch(`/api/portal/invoices/${params.invoiceId}`, { credentials: 'include' });
    if (res.status === 404) {
      setMissing(true);
      throw new Error('INVOICE_NOT_FOUND');
    }
    if (!res.ok) {
      throw new Error('PORTAL_QUERY_FAILED');
    }
    const data = (await res.json()) as { invoice: InvoiceDetail };
    setInvoice(data.invoice);
    return data.invoice;
  }, [params.invoiceId]);

  useEffect(() => {
    refreshInvoice().catch(() => setMissing(true));
  }, [refreshInvoice]);

  useEffect(() => {
    const url = new URL(window.location.href);
    const redirectStatus = url.searchParams.get('redirect_status');
    if (!redirectStatus) return;

    url.searchParams.delete('payment_intent');
    url.searchParams.delete('payment_intent_client_secret');
    url.searchParams.delete('redirect_status');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);

    if (redirectStatus === 'succeeded' || redirectStatus === 'processing') {
      setPaymentStatus('processing');
      setClientSecret(null);
    } else {
      setPaymentError('لم يكتمل الدفع. يمكنك المحاولة مرة أخرى.');
    }
  }, []);

  useEffect(() => {
    if (paymentStatus !== 'processing') return;

    let cancelled = false;
    (async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        try {
          const updatedInvoice = await refreshInvoice();
          if (cancelled) return;
          if (updatedInvoice.balance <= 0) {
            setPaymentStatus('succeeded');
            return;
          }
        } catch {
          if (!cancelled) setPaymentError('تم إرسال الدفع، لكن تعذر تحديث الفاتورة. أعد تحميل الصفحة بعد قليل.');
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [paymentStatus, refreshInvoice]);

  async function startPayment() {
    if (!stripePromise) {
      setPaymentError('الدفع الإلكتروني غير متاح حالياً. يرجى التواصل مع العيادة.');
      return;
    }

    setPaymentStarting(true);
    setPaymentError(null);
    setPaymentStatus(null);
    try {
      const response = await fetch('/api/portal/payments/intent', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoice_id: params.invoiceId }),
      });
      const result = (await response.json()) as {
        client_secret?: string | null;
        status?: string;
        error?: string;
      };

      if (!response.ok) {
        const messages: Record<string, string> = {
          INVOICE_NOT_FOUND: 'الفاتورة غير موجودة.',
          INVOICE_VOIDED: 'لا يمكن دفع فاتورة ملغاة.',
          INVOICE_NOT_PAYABLE: 'لا يوجد رصيد مستحق على هذه الفاتورة.',
          PROVIDER_NOT_CONNECTED: 'الدفع الإلكتروني غير مفعّل لدى العيادة حالياً.',
          PROVIDER_NOT_READY: 'الدفع الإلكتروني غير مفعّل لدى العيادة حالياً.',
          PROVIDER_READINESS_FAILED: 'تعذر التحقق من إعداد الدفع لدى العيادة.',
          PROVIDER_UNAVAILABLE: 'خدمة الدفع غير متاحة مؤقتاً. حاول مرة أخرى.',
        };
        setPaymentError(messages[result.error ?? ''] ?? 'تعذر بدء الدفع. حاول مرة أخرى أو تواصل مع العيادة.');
        return;
      }

      if (result.client_secret) {
        setClientSecret(result.client_secret);
      } else if (result.status === 'succeeded' || result.status === 'processing') {
        setPaymentStatus('processing');
      } else {
        setPaymentError('تعذر بدء الدفع. حاول مرة أخرى أو تواصل مع العيادة.');
      }
    } catch {
      setPaymentError('تعذر الاتصال بخدمة الدفع. تحقق من اتصالك وحاول مرة أخرى.');
    } finally {
      setPaymentStarting(false);
    }
  }

  function handlePaymentComplete(status: string) {
    setClientSecret(null);
    if (status === 'succeeded' || status === 'processing') {
      setPaymentStatus('processing');
      setPaymentError(null);
      return;
    }
    setPaymentError('تم إرسال الدفع، لكن حالته لم تتأكد بعد. حدّث الفاتورة بعد قليل.');
  }

  if (missing) return <main dir="rtl" style={{ padding: 40 }}><p>الفاتورة غير موجودة. <a href="/portal/invoices">عودة لفواتيري</a></p></main>;
  if (!invoice) return <main dir="rtl" style={{ padding: 40 }}>جارٍ التحميل…</main>;

  return (
    <main dir="rtl" style={{ maxWidth: 640, margin: '40px auto', padding: 24 }}>
      <a href="/portal/invoices" style={{ fontSize: 14 }}>← فواتيري</a>
      <h1 style={{ fontSize: 20, marginTop: 8 }}>{invoice.invoice_number}</h1>
      <p style={{ fontSize: 14, color: '#555' }}>
        الحالة: {invoice.status} · العملة: {invoice.currency ?? '—'} · الإصدار: {invoice.issued_at ?? '—'} · الاستحقاق: {invoice.due_at ?? '—'}
      </p>
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 12, fontSize: 14 }}>
        <thead>
          <tr>
            <th style={{ textAlign: 'right', borderBottom: '1px solid #ccc' }}>الوصف</th>
            <th style={{ borderBottom: '1px solid #ccc' }}>الكمية</th>
            <th style={{ borderBottom: '1px solid #ccc' }}>السعر</th>
            <th style={{ borderBottom: '1px solid #ccc' }}>الإجمالي</th>
          </tr>
        </thead>
        <tbody>
          {invoice.items.map((it, i) => (
            <tr key={i}>
              <td style={{ padding: '6px 0' }}>{it.description ?? '—'}</td>
              <td style={{ textAlign: 'center' }}>{it.quantity}</td>
              <td style={{ textAlign: 'center' }}>{it.unit_price}</td>
              <td style={{ textAlign: 'center' }}>{it.line_total}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ marginTop: 12, fontSize: 15 }}>
        <div>الإجمالي: <strong>{invoice.total}</strong></div>
        <div>المدفوع: {invoice.paid}</div>
        <div>المتبقي: <strong>{invoice.balance}</strong></div>
      </div>
      {paymentError && <p role="alert" style={{ color: '#b91c1c', marginTop: 16 }}>{paymentError}</p>}
      {paymentStatus === 'processing' && (
        <p role="status" style={{ color: '#92400e', marginTop: 16 }}>
          قيد معالجة الدفع وتحديث الفاتورة…
        </p>
      )}
      {paymentStatus === 'succeeded' && (
        <p role="status" style={{ color: '#15803d', marginTop: 16 }}>
          تم الدفع بنجاح.
        </p>
      )}
      {invoice.balance > 0 && invoice.status !== 'voided' && !clientSecret && paymentStatus !== 'processing' && (
        <button
          type="button"
          onClick={startPayment}
          disabled={paymentStarting}
          style={{
            marginTop: 16,
            border: 0,
            borderRadius: 6,
            background: paymentStarting ? '#94a3b8' : '#0f766e',
            color: '#fff',
            cursor: paymentStarting ? 'wait' : 'pointer',
            padding: '10px 16px',
          }}
        >
          {paymentStarting ? 'جارٍ تجهيز الدفع…' : 'ادفع الآن'}
        </button>
      )}
      {clientSecret && (
        <section style={{ marginTop: 20, border: '1px solid #e2e8f0', borderRadius: 8, padding: 16 }}>
          <h2 style={{ fontSize: 17, margin: 0 }}>الدفع الآمن</h2>
          <Elements stripe={stripePromise} options={{ clientSecret }}>
            <PaymentForm onComplete={handlePaymentComplete} />
          </Elements>
        </section>
      )}
    </main>
  );
}
