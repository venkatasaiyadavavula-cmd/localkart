export function isValidAdminPassword(password: string): boolean {
  return password.length >= 12 && password.length <= 50 &&
    /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password) && /[^A-Za-z0-9]/.test(password);
}
