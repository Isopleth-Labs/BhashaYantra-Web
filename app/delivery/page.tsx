import type { Metadata } from 'next';
import { LegalShell } from '../legal-shell';

export const metadata: Metadata = { title: 'Digital Delivery Policy | BhashaYantra', description: 'BhashaYantra is delivered digitally. No physical shipment occurs.' };

export default function DeliveryPage() {
  return <LegalShell eyebrow="FULFILMENT" title="Digital Delivery Policy"><h2>No physical shipment</h2><p>BhashaYantra is delivered through its website and browser Workstation. No CD, USB drive, printed package or other physical item is shipped.</p><h2>How delivery works</h2><ol><li>Select a published plan and request the matching secure payment link.</li><li>Complete payment on the Razorpay-hosted page.</li><li>After successful payment confirmation, Isopleth Labs sends or enables the applicable digital access and activation instructions.</li><li>Follow the instructions to sign in to the BhashaYantra website and register your browser installation.</li></ol><h2>Delivery timing</h2><p>Digital fulfilment begins after successful payment-provider confirmation. Most requests are handled promptly, but account verification or payment review may require up to two business days.</p><h2>Delivery problems</h2><p>If access or activation instructions have not arrived, check the email address used for the order and its spam folder, then contact <a href="mailto:isoplethlabs@gmail.com">isoplethlabs@gmail.com</a> with the account email and payment ID. Do not send an OTP, UPI PIN, card PIN or password.</p><h2>Device rule</h2><p>Individual plans are for one named user and include a registered browser installation. Support-authorised transfer may be required when changing installations.</p></LegalShell>;
}

