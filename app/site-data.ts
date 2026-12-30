export const supportEmail = 'isoplethlabs@gmail.com';

export const productPlans = [
  {
    id: 'exam-pass-30',
    name: 'Exam Pass',
    price: '₹149',
    period: '30 days',
    description: 'Focused access for one exam-preparation window.',
  },
  {
    id: 'exam-pass-90',
    name: 'Exam Pass+',
    price: '₹349',
    period: '90 days',
    description: 'A full preparation season with more time to practise and retest.',
    featured: true,
  },
  {
    id: 'individual-pro',
    name: 'Individual Pro',
    price: '₹799',
    period: '365 days',
    description: 'Long-term personal access to the complete browser Workstation.',
  },
] as const;

export const typingModes = [
  ['BhashaYantra Smart', 'Roman-phonetic Hindi input with automatic Unicode composition.'],
  ['Classic Hindi', 'Familiar classic Hindi key patterns for experienced typists.'],
  ['INSCRIPT', 'Government-standard Devanagari keyboard layout.'],
  ['Remington GAIL', 'Layout-aware Hindi typing and practice.'],
  ['Remington CBI', 'Dedicated CBI-style Hindi layout profile.'],
  ['English QWERTY', 'English typing, practice, tests, and workplace drills.'],
] as const;

export const productModules = [
  ['01', 'Start Typing', 'Live Hindi and English typing with Unicode preview, per-layout drafts, and on-screen key guidance.'],
  ['02', 'Convert Document', 'Verified KrutiDev 010 and Unicode text conversion with side-by-side review and export.'],
  ['03', 'Typing Practice', 'Structured lessons that progress from keys and words to sentences and passages.'],
  ['04', 'Typing Test', 'Timed exam-style tests with WPM, KDPH, accuracy, and detailed error analysis.'],
  ['05', 'Stenography', 'Separate dictation and transcription phases for Hindi and English practice.'],
  ['06', 'Office Skills', 'Focused Word-formatting and Excel-data-entry efficiency exercises.'],
] as const;

