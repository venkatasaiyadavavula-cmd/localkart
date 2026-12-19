import { MessageCircle } from 'lucide-react';
import { getSupportWhatsAppUrl } from '@/lib/support-whatsapp';

export function SupportWhatsAppButton({ className = '' }: { className?: string }) {
  const href = getSupportWhatsAppUrl(process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP);
  if (!href) return null;
  return <a href={href} target="_blank" rel="noreferrer" className={`inline-flex items-center justify-center gap-2 text-primary hover:underline ${className}`}>
    <MessageCircle className="h-4 w-4" /> Chat with support on WhatsApp
  </a>;
}
