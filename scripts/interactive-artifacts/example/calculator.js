(() => {
  const form = document.getElementById('calculator');
  const fields = ['runs', 'cost', 'budget'].map((id) => document.getElementById(id));
  const [runs, cost, budget] = fields;
  const byId = (id) => document.getElementById(id);
  const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  function update() {
    const decimalCents = (value) => {
      if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return NaN;
      const [whole, fraction = ''] = value.split('.');
      return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    };
    const r = runs.value === '' ? NaN : Number(runs.value);
    const c = decimalCents(cost.value);
    const b = decimalCents(budget.value);
    const valid = Number.isInteger(r) && r >= 0 && r <= 1000000 && Number.isSafeInteger(c) && c >= 0 && c <= 100000000 && Number.isSafeInteger(b) && b >= 0 && b <= 100000000000;
    byId('error').textContent = valid ? '' : 'Enter whole runs and non-negative dollar amounts with at most two decimal places, within the stated limits.';
    if (!valid) { ['total', 'remaining', 'capacity', 'status'].forEach((id) => { byId(id).textContent = '—'; }); return; }
    const total = r * c;
    byId('total').textContent = currency.format(total / 100);
    byId('remaining').textContent = currency.format((b - total) / 100);
    byId('capacity').textContent = c === 0 ? 'No cost-based limit' : Math.floor(b / c).toLocaleString('en-US');
    byId('status').textContent = total > b ? 'Over budget' : 'Within budget';
  }
  form.addEventListener('input', update);
  form.addEventListener('reset', () => { requestAnimationFrame(update); });
  update();
})();
