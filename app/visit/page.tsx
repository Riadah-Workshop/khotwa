import type {Metadata} from 'next';
import VisitForm from './visit-form';
import './visit.css';

// The page a visitor reaches by scanning the school's QR code. No account, no session: see docs/VISITOR-PORTAL.md.
// It is not for search engines, and the address (which carries the school's secret link) is not passed on to other sites.
export const metadata: Metadata = {
  title: 'تسجيل زيارة | Visitor registration',
  robots: {index: false, follow: false},
  referrer: 'no-referrer',
};

export default function VisitPage() {
  return <VisitForm />;
}
