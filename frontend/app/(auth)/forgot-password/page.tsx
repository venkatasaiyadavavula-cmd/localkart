import Link from 'next/link';
import { ChevronLeft, KeyRound, MessageCircle } from 'lucide-react';
import { buildLoginUrl } from '@/lib/auth-routes';
import { getRuntimeSupportWhatsAppUrl } from '@/lib/support-whatsapp';

// The public support number is read from the running frontend server, not baked into a client bundle.
export const dynamic = 'force-dynamic';

export default function ForgotPasswordPage() {
  const supportUrl = getRuntimeSupportWhatsAppUrl();

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-4">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <div className="mb-4 inline-flex rounded-full bg-primary/10 p-4">
            <KeyRound className="h-8 w-8 text-primary" />
          </div>
          <h1 className="mb-2 text-xl font-bold text-gray-900">Reset Password</h1>
          <p className="text-sm text-gray-500">To reset your password, please contact LocalKart support.</p>
        </div>

        {supportUrl && (
          <a href={supportUrl} target="_blank" rel="noopener noreferrer" className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-soft hover:bg-primary/90">
            <MessageCircle className="mr-2 h-4 w-4" /> Chat on WhatsApp
          </a>
        )}

        <Link href={buildLoginUrl({ intent: 'customer' })} className="flex items-center justify-center gap-1 text-sm font-semibold text-primary">
          <ChevronLeft className="h-4 w-4" /> Back to login
        </Link>
      </div>
    </div>
  );
}
