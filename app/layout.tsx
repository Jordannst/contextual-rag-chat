import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/mona-sans/wdth.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'Contextual RAG Chat',
  description: 'Ask questions about your files and see the page behind each answer.',
};

export const viewport: Viewport = { themeColor: '#0c0b0e', colorScheme: 'dark' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
