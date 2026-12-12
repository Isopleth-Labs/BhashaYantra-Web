'use client';

import { useId, useState, type FormEvent } from 'react';
import { supportEmail } from './site-data';
import { contactTopics, contactLimits, createContactDraft, type ContactErrors, type ContactField } from './contact-draft';

export function ContactForm() {
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [errors, setErrors] = useState<ContactErrors>({});
  const statusId = useId();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const draft = createContactDraft({
      name: String(form.get('name') || ''),
      email: String(form.get('email') || ''),
      topic: String(form.get('topic') || ''),
      message: String(form.get('message') || ''),
    }, supportEmail);
    setErrors(draft.errors);
    if (!draft.href) {
      setStatus('error');
      const firstField = Object.keys(draft.errors)[0];
      const control = event.currentTarget.elements.namedItem(firstField);
      if (control instanceof HTMLElement) control.focus();
      return;
    }
    setStatus('success');
    window.location.href = draft.href;
  }

  function fieldStatus(field: ContactField) {
    return { 'aria-invalid': !!errors[field], 'aria-describedby': statusId };
  }

  return (
    <form className="contact-form" onSubmit={submit} noValidate>
      <div className="contact-form-heading"><span>DIRECT CONTACT</span><h2>Tell us what you need.</h2><p>This prepares a message in your email app. Nothing is silently uploaded or claimed as sent.</p></div>
      <div className="contact-form-grid">
        <label><span>Name</span><input name="name" autoComplete="name" maxLength={contactLimits.name} {...fieldStatus('name')} required /></label>
        <label><span>Email</span><input name="email" type="email" autoComplete="email" maxLength={contactLimits.email} {...fieldStatus('email')} required /></label>
        <label><span>Topic</span><select name="topic" defaultValue="Product support" {...fieldStatus('topic')} required>{contactTopics.map(topic => <option key={topic}>{topic}</option>)}</select></label>
        <label className="contact-message"><span>Message</span><textarea name="message" rows={6} minLength={20} maxLength={contactLimits.message} {...fieldStatus('message')} required placeholder="Include your Windows version, app version, or payment ID when relevant." /></label>
      </div>
      <div className="contact-form-action"><button type="submit">Prepare email <span>→</span></button><p id={statusId} className={`form-status is-${status}`} role="status" aria-live="polite">{status === 'success' ? `Your email app should open with a draft addressed to ${supportEmail}.` : status === 'error' ? Object.values(errors).join(' ') : 'Never include passwords, OTPs, UPI PINs, or card PINs.'}</p></div>
    </form>
  );
}
