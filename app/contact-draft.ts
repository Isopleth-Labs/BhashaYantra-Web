// Pure validation: the website prepares a draft, never uploads or sends it.
export const contactTopics = [
  'Product support',
  'Licence or activation',
  'Payment or refund',
  'Institute enquiry',
  'Business enquiry',
] as const;

export const contactLimits = { name: 80, email: 254, message: 1000 } as const;
export type ContactField = 'name' | 'email' | 'topic' | 'message';
export type ContactInput = Record<ContactField, string>;
export type ContactErrors = Partial<Record<ContactField, string>>;

const invalidHeader = /[\p{Cc}\p{Cs}]/u;
const invalidMessage = /[\p{Cc}\p{Cs}]/u;

export function validateContact(input: ContactInput) {
  const values: ContactInput = {
    name: input.name.trim(),
    email: input.email.trim(),
    topic: input.topic.trim(),
    message: input.message.trim(),
  };
  const errors: ContactErrors = {};
  if (!values.name || values.name.length > contactLimits.name || invalidHeader.test(input.name)) {
    errors.name = `Please enter a name of up to ${contactLimits.name} characters, without line breaks.`;
  }
  if (!values.email || values.email.length > contactLimits.email || invalidHeader.test(input.email)
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(values.email)) {
    errors.email = 'Please enter a valid email address.';
  }
  if (!contactTopics.some(topic => topic === values.topic) || invalidHeader.test(input.topic)) {
    errors.topic = 'Please choose one of the available topics.';
  }
  // Body newlines/tabs are useful; all other controls and lone surrogates are not.
  if (values.message.length < 20 || values.message.length > contactLimits.message
    || invalidMessage.test(input.message.replace(/[\r\n\t]/g, ''))) {
    errors.message = `Please enter a message between 20 and ${contactLimits.message} characters.`;
  }
  return { values, errors, valid: Object.keys(errors).length === 0 };
}

export function createContactDraft(input: ContactInput, recipient: string) {
  const result = validateContact(input);
  // Even an internal caller must pass validation before encoding a URI.
  if (!result.valid) return { ...result, href: null };
  if (invalidHeader.test(recipient) || !/^[^\s@?&#]+@[^\s@?&#]+\.[^\s@?&#]+$/u.test(recipient)) {
    throw new Error('Invalid configured contact recipient.');
  }
  const { name, email, topic, message } = result.values;
  const subject = `BhashaYantra ${topic} — ${name}`;
  const body = `Name: ${name}\nEmail: ${email}\nTopic: ${topic}\n\n${message}`;
  const href = `mailto:${recipient}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return { ...result, href };
}
