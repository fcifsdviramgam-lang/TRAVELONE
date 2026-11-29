export interface SplitParticipant {
  name: string;
}

export interface SplitExpenseItem {
  paidByName: string;
  amountInr: number;
}

export interface MemberBalance {
  name: string;
  paidInr: number;
  shareInr: number;
  netInr: number; // positive = owed money, negative = owes money
}

export interface SettlementTransfer {
  from: string;
  to: string;
  amountInr: number;
}

export interface SplitCalculation {
  totalSpendInr: number;
  perPersonShareInr: number;
  balances: MemberBalance[];
  settlements: SettlementTransfer[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function calculateGroupSplit(
  participants: SplitParticipant[],
  expenses: SplitExpenseItem[],
  fallbackPayer = "Trip Lead"
): SplitCalculation {
  const uniqueNames = Array.from(
    new Set(
      participants
        .map((p) => p.name.trim())
        .filter(Boolean)
    )
  );

  // Include any payer referenced in expenses who wasn't explicitly listed
  for (const e of expenses) {
    const payer = (e.paidByName || fallbackPayer).trim();
    if (payer && !uniqueNames.includes(payer)) {
      uniqueNames.push(payer);
    }
  }

  if (uniqueNames.length === 0) {
    uniqueNames.push(fallbackPayer);
  }

  const paidMap = new Map<string, number>();
  for (const name of uniqueNames) paidMap.set(name, 0);

  let totalSpend = 0;
  for (const e of expenses) {
    const amt = Number(e.amountInr) || 0;
    if (amt <= 0) continue;
    totalSpend += amt;
    const payer = (e.paidByName || fallbackPayer).trim();
    paidMap.set(payer, (paidMap.get(payer) || 0) + amt);
  }

  totalSpend = round2(totalSpend);
  const perPerson = round2(totalSpend / uniqueNames.length);

  const balances: MemberBalance[] = uniqueNames.map((name) => {
    const paidInr = round2(paidMap.get(name) || 0);
    const netInr = round2(paidInr - perPerson);
    return { name, paidInr, shareInr: perPerson, netInr };
  });

  // Greedy settlement matching debtors -> creditors with minimum transfers
  const debtors = balances
    .filter((b) => b.netInr < -0.01)
    .map((b) => ({ name: b.name, owes: round2(-b.netInr) }))
    .sort((a, b) => b.owes - a.owes);

  const creditors = balances
    .filter((b) => b.netInr > 0.01)
    .map((b) => ({ name: b.name, gets: round2(b.netInr) }))
    .sort((a, b) => b.gets - a.gets);

  const settlements: SettlementTransfer[] = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const transfer = round2(Math.min(debtors[i].owes, creditors[j].gets));
    if (transfer > 0.01) {
      settlements.push({
        from: debtors[i].name,
        to: creditors[j].name,
        amountInr: transfer,
      });
    }
    debtors[i].owes = round2(debtors[i].owes - transfer);
    creditors[j].gets = round2(creditors[j].gets - transfer);
    if (debtors[i].owes <= 0.01) i++;
    if (creditors[j].gets <= 0.01) j++;
  }

  return {
    totalSpendInr: totalSpend,
    perPersonShareInr: perPerson,
    balances,
    settlements,
  };
}
