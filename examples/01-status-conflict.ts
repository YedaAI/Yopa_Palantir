// Runnable end-to-end walkthrough.
//
// Drives one OrderException through the same deterministic path the operator
// app takes, prints the top RecommendedResolution with citations, prompts
// for `approve y/n`, and emits a fake audit row. No Foundry tenant or model
// API key required. The "recommendation" is a rule-based stand-in for
// logic/recommend_action — equivalent to the heuristic in app/scripts/
// build-fixture.ts. The point of the example is the data path, not the
// recommendation quality.

import { createInterface } from 'node:readline/promises';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { stdin as input, stdout as output } from 'node:process';
import { fileURLToPath } from 'node:url';

import { classify, match, type Customer, type SourceOrderRow } from '@yopa/functions';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SAMPLE = join(__dirname, '..', 'sample-data');
const NOW = new Date('2026-05-11T12:00:00Z');

// ---- CSV loader (same shape as app/scripts/build-fixture.ts) -------------

function parseCsv(text: string): Array<Record<string, string>> {
  const lines = text.replace(/\r\n/g, '\n').split('\n').filter((l) => l.length > 0);
  const headerLine = lines[0];
  if (!headerLine) return [];
  const headers = splitCsvLine(headerLine);
  return lines.slice(1).map((line) => {
    const cells = splitCsvLine(line);
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      row[h] = cells[i] ?? '';
    });
    return row;
  });
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let buf = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        buf += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        buf += ch ?? '';
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(buf);
      buf = '';
    } else {
      buf += ch ?? '';
    }
  }
  out.push(buf);
  return out;
}

function loadCustomers(): Customer[] {
  return parseCsv(readFileSync(join(SAMPLE, 'customers.csv'), 'utf8')).map((r) => ({
    id: r.id ?? '',
    name: r.name ?? '',
    tier: (r.tier ?? 'standard') as Customer['tier'],
    region: (r.region ?? 'NA-East') as Customer['region'],
    primary_owner: r.primary_owner ?? '',
    source_a_customer_id: r.source_a_customer_id ?? '',
    source_b_customer_id: r.source_b_customer_id ?? '',
  }));
}

function loadOrders(file: string): SourceOrderRow[] {
  return parseCsv(readFileSync(join(SAMPLE, file), 'utf8')).map((r) => ({
    order_id: r.order_id ?? '',
    customer_id: r.customer_id ?? '',
    external_po: r.external_po ?? '',
    status: (r.status ?? 'open') as SourceOrderRow['status'],
    due_date: r.due_date ?? '',
    owner: r.owner ?? '',
    quantity: Number(r.quantity ?? '0'),
    unit_price: Number(r.unit_price ?? '0'),
  }));
}

// ---- Main ----------------------------------------------------------------

async function main(): Promise<void> {
  const customers = loadCustomers();
  const ordersA = loadOrders('orders_system_a.csv');
  const ordersB = loadOrders('orders_system_b.csv');

  const result = match({ customers, ordersA, ordersB });

  // Find the first matched candidate that classifies as status_conflict.
  const statusConflict = result.matched
    .map((cand) => ({ cand, type: classify(cand, { now: NOW }) }))
    .find((p) => p.type === 'status_conflict');

  if (!statusConflict) {
    console.error('No status_conflict candidate found in the fixture. Regenerate sample-data.');
    process.exit(1);
  }

  const { cand } = statusConflict;
  const customer = customers.find(
    (c) => c.source_a_customer_id === cand.a.customer_id || c.source_b_customer_id === cand.b.customer_id,
  );
  if (!customer) {
    console.error('Customer crosswalk lookup failed; aborting.');
    process.exit(1);
  }

  console.log('');
  console.log('======================================================================');
  console.log(`Yopa example walkthrough: status_conflict on ${customer.name} (${customer.tier} tier)`);
  console.log('======================================================================');
  console.log('');
  console.log('Source A:');
  printRow(cand.a);
  console.log('');
  console.log('Source B:');
  printRow(cand.b);
  console.log('');
  console.log('Divergent fields:');
  for (const field of (['status', 'due_date', 'owner', 'quantity', 'unit_price'] as const)) {
    if (String(cand.a[field]) !== String(cand.b[field])) {
      console.log(`  • ${field}: A=${String(cand.a[field])}  vs  B=${String(cand.b[field])}`);
    }
  }
  console.log('');
  console.log('Recommendation (rule-based stand-in for logic/recommend_action):');
  console.log(`  action_type   : AssignOwner`);
  console.log(`  rationale     : Status diverges; reassign to the customer's primary owner.`);
  console.log(`  payload       : { unified_order_id: "${cand.unified_id}", new_owner: "${customer.primary_owner}" }`);
  console.log(`  citations     :`);
  console.log(`                  - source=a ref=${cand.a.order_id} field=status`);
  console.log(`                  - source=b ref=${cand.b.order_id} field=status`);
  console.log(`  score         : 0.78`);
  console.log('');

  const rl = createInterface({ input, output });
  const answer = (await rl.question('Approve this recommendation? (y/n) ')).trim().toLowerCase();
  rl.close();

  const decision = answer === 'y' || answer === 'yes' ? 'approved' : 'rejected';
  const approvalTaskId = `AT-EXAMPLE-${Date.now()}`;

  console.log('');
  console.log('Audit row:');
  console.log(JSON.stringify(
    {
      id: approvalTaskId,
      resolution_id: 'RR-example',
      reviewer: 'example.operator',
      decision,
      decided_at: new Date().toISOString(),
      ...(decision === 'rejected' ? { comment: 'Rejected via example script.' } : {}),
      ...(decision === 'approved' ? { applied_action_id: 'ACT-example' } : {}),
    },
    null,
    2,
  ));
  console.log('');

  if (decision === 'approved') {
    console.log(`Applied effect: UnifiedOrder ${cand.unified_id}.owner = ${customer.primary_owner}`);
    console.log('(In the operator app this would mutate the OSDK row; here it is printed only.)');
  } else {
    console.log('No writeback performed. The ApprovalTask above is still recorded.');
  }
}

function printRow(row: SourceOrderRow): void {
  console.log(`  order_id      : ${row.order_id}`);
  console.log(`  customer_id   : ${row.customer_id}`);
  console.log(`  external_po   : ${row.external_po}`);
  console.log(`  status        : ${row.status}`);
  console.log(`  due_date      : ${row.due_date}`);
  console.log(`  owner         : ${row.owner}`);
  console.log(`  quantity      : ${row.quantity}`);
  console.log(`  unit_price    : ${row.unit_price}`);
}

void main();
