'use client';

import { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { registerWithConfirmSchema, type RegisterWithConfirmFormValues } from '@/lib/validators/auth.schema';
import { Eye, EyeOff, User, Phone, Mail, Lock, ArrowRight, Loader2, Store, ShoppingBag } from 'lucide-react';
import { toast } from 'sonner';
import { getApiErrorMessage } from '@/lib/api/errors';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuthStore } from '@/hooks/use-auth';
import { AuthIntentShell } from '@/components/auth/auth-intent-shell';
import {
  buildLoginUrl,
  buildRegisterUrl,
  getAuthTheme,
  getRegisterMode,
  parseAuthIntent,
  preserveAuthQuery,
  SELLER_ONBOARDING_PATH,
} from '@/lib/auth-routes';

type RegisterFormData = RegisterWithConfirmFormValues;

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const registerMode = getRegisterMode(searchParams);
  const intent = registerMode === 'chooser' ? 'customer' : registerMode;
  const theme = getAuthTheme(intent);
  const redirectParam = searchParams.get('redirect');
  const { register: registerUser, convertToSeller, isLoading } = useAuthStore();
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [conversionRequired, setConversionRequired] = useState(false);
  const [existingPassword, setExistingPassword] = useState('');
  const [conversionConfirmed, setConversionConfirmed] = useState(false);
  const [conversionError, setConversionError] = useState('');
  const [converting, setConverting] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormData>({
    resolver: zodResolver(registerWithConfirmSchema),
    defaultValues: { name: '', phone: '', email: '', password: '', confirmPassword: '' },
  });

  const authQuery = preserveAuthQuery(intent, redirectParam);
  const loginHref = `/login?${authQuery}`;

  const onSubmit = async (data: RegisterFormData) => {
    try {
      const { confirmPassword, ...payload } = data;

      const result = await registerUser({
        ...payload,
        role: intent,
      });
      if (intent === 'seller' && result?.conversionRequired === true) {
        setConversionRequired(true);
        return;
      }

      toast.success('Account created! Please sign in to continue.');
      router.push(loginHref);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Registration failed. Please try again.'));
    }
  };

  const onConvertCustomer = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setConversionError('');
    if (!existingPassword || !conversionConfirmed) return;
    setConverting(true);
    try {
      await convertToSeller(watch('phone'), existingPassword, true);
      toast.success('Your account is ready. Set up your shop to continue.');
      router.replace(SELLER_ONBOARDING_PATH);
    } catch (error: unknown) {
      setConversionError(getApiErrorMessage(error, 'Invalid credentials or too many attempts. Try again later.'));
    } finally {
      setConverting(false);
    }
  };

  if (registerMode === 'chooser') {
    const customerHref = buildRegisterUrl({ intent: 'customer', redirect: redirectParam || undefined });
    const sellerHref = buildRegisterUrl({ intent: 'seller', redirect: redirectParam || SELLER_ONBOARDING_PATH });
    return (
      <AuthIntentShell intent="customer">
        <div className="space-y-6">
          <div className="text-center">
            <h1 className="text-xl font-bold sm:text-2xl">How do you want to use LocalKart?</h1>
            <p className="mt-2 text-sm text-muted-foreground">Choose the account that fits you best.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <section className="flex min-w-0 flex-col rounded-xl border p-4 sm:p-5">
              <ShoppingBag className="mb-3 h-6 w-6 text-primary" aria-hidden="true" />
              <h2 className="font-semibold">Customer</h2>
              <p className="mt-1 flex-1 text-sm text-muted-foreground">Shop from local stores near you</p>
              <Button asChild className="mt-4 w-full whitespace-normal px-2 text-xs sm:text-sm">
                <Link href={customerHref}>Continue as Customer</Link>
              </Button>
            </section>
            <section className="flex min-w-0 flex-col rounded-xl border p-4 sm:p-5">
              <Store className="mb-3 h-6 w-6 text-violet-600" aria-hidden="true" />
              <h2 className="font-semibold">Seller</h2>
              <p className="mt-1 flex-1 text-sm text-muted-foreground">Sell your products to customers nearby</p>
              <Button asChild className="mt-4 w-full whitespace-normal px-2 text-xs sm:text-sm">
                <Link href={sellerHref}>Continue as Seller</Link>
              </Button>
            </section>
          </div>
          <p className="text-center text-sm text-muted-foreground">
            Already have an account?{' '}
            <Link href={buildLoginUrl({ intent: 'customer', redirect: redirectParam || undefined })} className="font-semibold text-primary hover:underline">Log in</Link>
          </p>
        </div>
      </AuthIntentShell>
    );
  }

  if (conversionRequired) {
    return (
      <AuthIntentShell intent="seller">
        <div className="space-y-5">
          <div>
            <h1 className="text-xl font-bold sm:text-2xl">Continue as a seller</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              This number is registered as a customer account. Enter your password to turn it into a seller account.
            </p>
          </div>
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm leading-relaxed text-amber-950">
            After this, this number works as a seller account. To shop as a customer you will need a different number.
          </div>
          <form onSubmit={onConvertCustomer} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="existing-account-password">Existing account password</Label>
              <Input id="existing-account-password" type="password" autoComplete="current-password" value={existingPassword} onChange={(event) => setExistingPassword(event.target.value)} required />
            </div>
            <div className="flex items-start gap-3">
              <Checkbox id="conversion-confirmation" checked={conversionConfirmed} onCheckedChange={(checked) => setConversionConfirmed(checked === true)} className="mt-0.5" />
              <Label htmlFor="conversion-confirmation" className="cursor-pointer text-sm font-normal leading-relaxed">I understand and want to continue.</Label>
            </div>
            {conversionError && <p role="alert" className="text-sm text-destructive">{conversionError}</p>}
            <Button type="submit" className="w-full" disabled={!conversionConfirmed || !existingPassword || converting}>
              {converting ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Updating account…</> : 'Continue as Seller'}
            </Button>
            <button type="button" className="w-full text-sm text-muted-foreground underline" onClick={() => { setConversionRequired(false); setExistingPassword(''); setConversionConfirmed(false); }}>
              Back to registration
            </button>
          </form>
        </div>
      </AuthIntentShell>
    );
  }

  return (
    <AuthIntentShell intent={intent}>
      <div>
        <div className="mb-8 text-center lg:text-left">
          <h1
            className="font-heading text-2xl font-bold sm:text-3xl"
            style={{ fontFamily: 'var(--font-display, Syne, sans-serif)' }}
          >
            {theme.registerHeadline}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">{theme.registerSubline}</p>
          {intent === 'seller' && (
            <p className="mt-3 rounded-lg bg-violet-50 px-3 py-2 text-left text-xs leading-relaxed text-violet-950">
              Use your shop&apos;s phone number. One phone number can have only one account.
            </p>
          )}
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="name">Full Name</Label>
            <div className="relative">
              <User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input id="name" type="text" autoComplete="name" placeholder="John Doe" className="pl-10" {...register('name')} />
            </div>
            {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="phone">Phone Number</Label>
            <div className="relative">
              <Phone className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input id="phone" type="tel" inputMode="numeric" autoComplete="tel" placeholder="9876543210" className="pl-10" {...register('phone')} />
            </div>
            {errors.phone && <p className="text-xs text-destructive">{errors.phone.message}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="email">
              Email <span className="text-muted-foreground">(Optional)</span>
            </Label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input id="email" type="email" inputMode="email" autoComplete="email" placeholder="john@example.com" className="pl-10" {...register('email')} />
            </div>
            {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="password"
                autoComplete="new-password"
                type={showPassword ? 'text' : 'password'}
                placeholder="••••••••"
                className="pl-10 pr-10"
                {...register('password')}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.password && <p className="text-xs text-destructive">{errors.password.message}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirmPassword">Confirm Password</Label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="confirmPassword"
                autoComplete="new-password"
                type={showConfirmPassword ? 'text' : 'password'}
                placeholder="••••••••"
                className="pl-10 pr-10"
                {...register('confirmPassword')}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              >
                {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.confirmPassword && (
              <p className="text-xs text-destructive">{errors.confirmPassword.message}</p>
            )}
          </div>

          {intent === 'seller' && (
            <p
              className="rounded-xl border p-3 text-xs"
              style={{
                background: 'rgba(124,58,237,0.06)',
                borderColor: 'rgba(124,58,237,0.15)',
                color: '#5B21B6',
              }}
            >
              After sign-in you&apos;ll set up your shop profile and start listing products on LocalKart.
            </p>
          )}

          <Button
            type="submit"
            className="w-full border-0 text-white"
            size="lg"
            disabled={isSubmitting || isLoading}
            style={{ background: theme.buttonGradient }}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Creating account...
              </>
            ) : (
              <>
                {intent === 'seller' ? 'Create Seller Account' : 'Create Account'}
                <ArrowRight className="ml-2 h-4 w-4" />
              </>
            )}
          </Button>
        </form>

        <div className="mt-6 space-y-4">
          <p className="text-center text-sm text-muted-foreground">
            Already have an account?{' '}
            <Link href={loginHref} className="font-semibold hover:underline" style={{ color: theme.accent }}>
              Log in
            </Link>
          </p>

          <Link
            href={intent === 'seller'
              ? buildRegisterUrl({ intent: 'customer' })
              : buildRegisterUrl({ intent: 'seller', redirect: SELLER_ONBOARDING_PATH })}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border px-3 py-3 text-center text-sm font-semibold leading-snug transition-colors hover:bg-muted/50"
          >
            {intent === 'seller' ? (
              <><ShoppingBag className="h-4 w-4 shrink-0" />Want to shop? Register as a customer</>
            ) : (
              <><Store className="h-4 w-4 shrink-0" />Own a shop? Register as a seller</>
            )}
          </Link>
        </div>
      </div>
    </AuthIntentShell>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      }
    >
      <RegisterForm />
    </Suspense>
  );
}
