import type { Metadata } from 'next';
import styles from './workspace.module.css';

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
