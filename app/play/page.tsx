import type { Metadata } from 'next';
import { ArenaWorkspace } from './arena-workspace';

export const metadata: Metadata = {
  title: 'Typing Arena | BhashaYantra',
  description: 'Practise typing with timed tests, multilingual vocabulary, sentence transcription and keyboard training.',
};

export default function PlayPage() {
  return <ArenaWorkspace />;
}
