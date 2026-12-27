import type { Metadata } from 'next';
import styles from './workspace.module.css';

// The outer document controls whether a software keyboard resizes the iframe.
export const viewport = {
  width: 'device-width',
  initialScale: 1,
  interactiveWidget: 'resizes-content',
} as const;

export const metadata: Metadata = {
  title: 'Browser Workstation | BhashaYantra',
  robots: { index: false, follow: false },
};

export default function WorkspacePage() {
  return (
    <main className={styles.page} id="main-content">
      <iframe
        title="BhashaYantra typing, conversion and training workspace"
        src="/workstation/index.html"
        className={styles.workspace}
        allow="microphone 'self'"
        allowFullScreen
      />
    </main>
  );
}
