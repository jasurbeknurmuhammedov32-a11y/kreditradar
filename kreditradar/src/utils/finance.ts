import type { ScheduleRow } from '../types.ts';

export function formatSom(value: number): string {
  if (!Number.isFinite(value)) return '0 so‘m';
  return `${Math.round(value).toLocaleString('ru-RU').replace(/,/g, ' ')} so‘m`;
}

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return Math.round(value).toLocaleString('ru-RU').replace(/,/g, ' ');
}

export function formatPercent(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return '0%';
  return `${value.toFixed(digits).replace('.', ',')}%`;
}

export interface LoanScheduleResult {
  rows: ScheduleRow[];
  firstMonthlyPayment: number;
  lastMonthlyPayment: number;
  totalPayment: number;
  totalInterest: number;
}

export function calculateLoanSchedule(
  principal: number,
  annualRate: number,
  months: number,
  type: 'annuity' | 'differential',
): LoanScheduleResult {
  const P = Math.max(0, principal);
  const n = Math.max(1, Math.min(360, Math.round(months)));
  const r = Math.max(0, annualRate) / 100 / 12;

  const rows: ScheduleRow[] = [];
  let balance = P;
  let totalPayment = 0;
  let totalInterest = 0;

  if (type === 'annuity') {
    const monthly =
      r === 0 ? P / n : (P * (r * Math.pow(1 + r, n))) / (Math.pow(1 + r, n) - 1);

    for (let m = 1; m <= n; m++) {
      const interestPart = balance * r;
      let principalPart = monthly - interestPart;
      let payment = monthly;

      if (m === n || principalPart > balance) {
        principalPart = balance;
        payment = principalPart + interestPart;
        balance = 0;
      } else {
        balance = Math.max(0, balance - principalPart);
      }

      totalPayment += payment;
      totalInterest += interestPart;

      rows.push({
        month: m,
        payment,
        principalPart,
        interestPart,
        balance,
      });
    }
  } else {
    const fixedPrincipal = P / n;
    for (let m = 1; m <= n; m++) {
      const interestPart = balance * r;
      const principalPart = m === n ? balance : fixedPrincipal;
      const payment = principalPart + interestPart;
      balance = Math.max(0, balance - principalPart);

      totalPayment += payment;
      totalInterest += interestPart;

      rows.push({
        month: m,
        payment,
        principalPart,
        interestPart,
        balance,
      });
    }
  }

  return {
    rows,
    firstMonthlyPayment: rows[0]?.payment ?? 0,
    lastMonthlyPayment: rows[rows.length - 1]?.payment ?? 0,
    totalPayment,
    totalInterest,
  };
}

export interface IrrAnalysisResult {
  monthlyRatePct: number;
  nominalAnnualPct: number; // r * 12 * 100
  effectiveAnnualPct: number; // ((1 + r)^12 - 1) * 100
  monthlyPayment: number;
  overpayment: number;
  markupPct: number;
  valid: boolean;
}

/**
 * Exact Newton-Raphson solver for monthly IRR of an installment plan
 * (cashPrice = PV, totalInstallmentPrice / months = equal monthly PMT).
 */
export function calculateInstallmentIRR(
  cashPrice: number,
  installmentPrice: number,
  months: number,
): IrrAnalysisResult {
  const PV = Math.max(0, cashPrice);
  const total = Math.max(0, installmentPrice);
  const n = Math.max(1, Math.min(120, Math.round(months)));
  const pmt = total / n;
  const overpayment = Math.max(0, total - PV);
  const markupPct = PV > 0 ? ((total - PV) / PV) * 100 : 0;

  if (PV <= 0 || total <= 0 || total <= PV) {
    return {
      monthlyRatePct: 0,
      nominalAnnualPct: 0,
      effectiveAnnualPct: 0,
      monthlyPayment: pmt,
      overpayment: 0,
      markupPct: 0,
      valid: PV > 0 && total > 0,
    };
  }

  // Solve f(r) = PV - pmt * (1 - (1 + r)^-n) / r = 0 using Newton-Raphson
  // with a safeguarded bracket fallback so it always converges cleanly.
  let r = Math.min(0.5, Math.max(0.005, (2 * (total - PV)) / (PV * (n + 1))));

  const f = (rate: number) => {
    if (rate <= 1e-10) return PV - pmt * n;
    const pow = Math.pow(1 + rate, -n);
    return PV - (pmt * (1 - pow)) / rate;
  };

  const df = (rate: number) => {
    const pow = Math.pow(1 + rate, -n);
    const powMinus1 = Math.pow(1 + rate, -n - 1);
    return -pmt * ((n * powMinus1 * rate - (1 - pow)) / (rate * rate));
  };

  let converged = false;
  for (let i = 0; i < 60; i++) {
    const val = f(r);
    const deriv = df(r);
    if (Math.abs(val) < 1e-7) {
      converged = true;
      break;
    }
    if (Math.abs(deriv) < 1e-12) break;
    const next = r - val / deriv;
    if (!Number.isFinite(next) || next <= 0 || next > 2) break;
    if (Math.abs(next - r) < 1e-10) {
      r = next;
      converged = true;
      break;
    }
    r = next;
  }

  // Bisection safeguard if Newton-Raphson drifted
  if (!converged) {
    let low = 1e-7;
    let high = 2.0;
    for (let i = 0; i < 80; i++) {
      const mid = (low + high) / 2;
      if (f(mid) > 0) {
        high = mid;
      } else {
        low = mid;
      }
      if (high - low < 1e-9) break;
    }
    r = (low + high) / 2;
  }

  const monthlyRatePct = r * 100;
  const nominalAnnualPct = r * 12 * 100;
  const effectiveAnnualPct = (Math.pow(1 + r, 12) - 1) * 100;

  return {
    monthlyRatePct,
    nominalAnnualPct,
    effectiveAnnualPct,
    monthlyPayment: pmt,
    overpayment,
    markupPct,
    valid: true,
  };
}

export interface DebtBurdenResult {
  ratioPct: number;
  maxRecommendedMonthly: number;
  remainingIncome: number;
  availableCreditMonthly: number;
  status: 'safe' | 'warning' | 'danger';
  statusLabel: string;
}

export function calculateDebtBurden(
  monthlyIncome: number,
  existingDebts: number,
  newLoanPayment: number,
): DebtBurdenResult {
  const income = Math.max(0, monthlyIncome);
  const totalDebt = Math.max(0, existingDebts) + Math.max(0, newLoanPayment);
  const ratioPct = income > 0 ? (totalDebt / income) * 100 : 0;
  const maxRecommendedMonthly = income * 0.5;
  const remainingIncome = income - totalDebt;
  const availableCreditMonthly = Math.max(0, maxRecommendedMonthly - existingDebts);

  let status: 'safe' | 'warning' | 'danger' = 'safe';
  let statusLabel = 'Xavfsiz zona';
  if (ratioPct > 50) {
    status = 'danger';
    statusLabel = 'Me’yordan yuqori (50%+)';
  } else if (ratioPct >= 35) {
    status = 'warning';
    statusLabel = 'Ehtiyotkor zona (35%–50%)';
  }

  return {
    ratioPct,
    maxRecommendedMonthly,
    remainingIncome,
    availableCreditMonthly,
    status,
    statusLabel,
  };
}
