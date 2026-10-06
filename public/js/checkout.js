const box = document.getElementById('paypal');
if (!window.paypal) {
  box.innerHTML = '<p class="err">PayPal could not load. Check that PAYPAL_CLIENT_ID in .env is a valid Sandbox client ID, restart the server and reload.</p>';
} else {
  const csrf = document.querySelector('meta[name=csrf]').content;
  const form = document.getElementById('ship');
  const post = (url, body) => fetch(url, { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify(body || {}) }).then(r => r.json());
  paypal.Buttons({
    style: { shape: 'pill', label: 'pay' },
    onClick: (d, actions) => form.reportValidity() ? actions.resolve() : actions.reject(),
    createOrder: () => post('/api/paypal/create', Object.fromEntries(new FormData(form)))
      .then(d => { if (!d.id) throw new Error(d.error || 'Could not start payment'); return d.id; }),
    onApprove: d => post('/api/paypal/capture', { orderID: d.orderID }).then(x => { location.href = x.ok ? '/orders?paid=1' : '/cart'; }),
    onError: () => alert('Payment could not be completed. You were not charged.')
  }).render('#paypal');
}
