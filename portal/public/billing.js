// Razorpay Checkout for Mark7 subscriptions. Loaded only when billing is configured.
(function () {
  var me = document.getElementById('billing-js');
  var csrf = document.querySelector('main[data-csrf]').getAttribute('data-csrf');
  var errBox = document.getElementById('checkout-error');
  function showError(msg) { errBox.textContent = msg; errBox.hidden = false; errBox.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  function post(url, data) {
    return fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'X-CSRF-Token': csrf }, body: JSON.stringify(data) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Request failed'); return j; }); });
  }
  document.querySelectorAll('[data-plan]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var plan = btn.getAttribute('data-plan'), label = btn.textContent;
      btn.disabled = true; btn.textContent = 'Opening checkout…'; errBox.hidden = true;
      post('/billing/checkout', { plan: plan }).then(function (s) {
        if (typeof window.Razorpay !== 'function') throw new Error('Checkout could not load. Check your connection and try again.');
        var rzp = new window.Razorpay({
          key: me.getAttribute('data-key'), subscription_id: s.subscriptionId, name: 'Mark7', description: s.description,
          prefill: { name: me.getAttribute('data-name'), email: me.getAttribute('data-email') },
          theme: { color: '#4F3BFF' },
          handler: function (resp) {
            resp.plan = plan;
            post('/billing/verify', resp).then(function () { window.location.href = '/dashboard'; })
              .catch(function (e) { showError(e.message + ' If money left your account, it will show here within a few minutes.'); });
          },
          modal: { ondismiss: function () { btn.disabled = false; btn.textContent = label; } }
        });
        rzp.on('payment.failed', function (r) { showError((r.error && r.error.description) || 'Payment failed. Try another method.'); });
        rzp.open();
      }).catch(function (e) { showError(e.message); btn.disabled = false; btn.textContent = label; });
    });
  });
})();
