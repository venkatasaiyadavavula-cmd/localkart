export type ManualSuspensionReason = 'commission_overdue' | 'admin';

export function manualSuspensionValidation(reason: string, unpaidAmount: number) {
  if (reason !== 'commission_overdue' && reason !== 'admin') return { valid: false, message: 'Choose a suspension reason.' };
  if (reason === 'commission_overdue' && !(Number(unpaidAmount) > 0)) {
    return { valid: false, message: 'There is nothing to pay for this shop. Choose “Other (admin must reopen)” instead.' };
  }
  return { valid: true, message: '' };
}
