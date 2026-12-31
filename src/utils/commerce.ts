export interface CostComparisonInput {
  monthlyReplies: number;
  moderatorSalary: number;
  moderatorsNeeded: number;
  aiCostPerReply: number;
}

export interface CostComparisonResult {
  humanMonthlyCost: number;
  humanCostPerReply: number;
  aiMonthlyCost: number;
  monthlySavings: number;
  savingsPercent: number;
}

export function calculateCostComparison(input: CostComparisonInput): CostComparisonResult {
  const replies = Math.max(1, Math.round(input.monthlyReplies));
  const salary = Math.max(0, input.moderatorSalary);
  const count = Math.max(1, input.moderatorsNeeded);
  const aiRate = Math.max(0.1, input.aiCostPerReply);

  const humanMonthlyCost = salary * count;
  const humanCostPerReply = Number((humanMonthlyCost / replies).toFixed(2));
  const aiMonthlyCost = Math.round(replies * aiRate);
  const monthlySavings = Math.max(0, humanMonthlyCost - aiMonthlyCost);
  const savingsPercent =
    humanMonthlyCost > 0 ? Math.min(99, Math.round((monthlySavings / humanMonthlyCost) * 100)) : 0;

  return {
    humanMonthlyCost,
    humanCostPerReply,
    aiMonthlyCost,
    monthlySavings,
    savingsPercent,
  };
}

export function isInsideDhakaAddress(address: string): boolean {
  const normalized = address.toLowerCase();
  const dhakaMarkers = [
    'dhaka',
    'ঢাকা',
    'mirpur',
    'মিরপুর',
    'uttara',
    'উত্তরা',
    'dhanmondi',
    'ধানমন্ডি',
    'gulshan',
    'গুলশান',
    'banani',
    'বনানী',
    'mohammadpur',
    'মোহাম্মদপুর',
    'badda',
    'বাড্ডা',
    'bashundhara',
    'বসুন্ধরা',
    'motijheel',
    'মতিঝিল',
    'farmgate',
    'ফার্মগেট',
  ];
  return dhakaMarkers.some((m) => normalized.includes(m));
}

export function calculateOrderTotals(
  unitPrice: number,
  quantity: number,
  address: string,
  insideCharge = 70,
  outsideCharge = 130
): { subtotal: number; deliveryCharge: number; totalAmount: number; isDhaka: boolean } {
  const safePrice = Math.max(0, Number(unitPrice) || 0);
  const safeQty = Math.max(1, Math.round(Number(quantity) || 1));
  const subtotal = safePrice * safeQty;
  const isDhaka = isInsideDhakaAddress(address);
  const deliveryCharge = isDhaka ? insideCharge : outsideCharge;
  return {
    subtotal,
    deliveryCharge,
    totalAmount: subtotal + deliveryCharge,
    isDhaka,
  };
}

export function isValidBdPhone(phone: string): boolean {
  const digits = phone.replace(/[\s\-+]/g, '');
  return /^(88)?01[3-9]\d{8}$/.test(digits);
}

export function decrementStockSafe(currentStock: number, quantity: number): number {
  const safeStock = Math.max(0, Math.floor(currentStock));
  const safeQty = Math.max(0, Math.floor(quantity));
  return Math.max(0, safeStock - safeQty);
}

export function formatTaka(amount: number): string {
  const num = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `৳${num.toLocaleString('en-IN')}`;
}

export function generateOrderNumber(existingCount: number): string {
  return `AP-${1040 + existingCount + 1}`;
}

export function sanitizeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}
