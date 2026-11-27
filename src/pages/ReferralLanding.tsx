import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { captureReferralCode } from '@/lib/deviceId';

/** /r/:code — records the click, remembers the code and opens sign-up with it filled in. */
export default function ReferralLanding() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  useEffect(() => {
    const c = code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
    captureReferralCode(c);
    navigate(c ? `/login?ref=${encodeURIComponent(c)}` : '/login', { replace: true });
  }, [code, navigate]);
  return null;
}
