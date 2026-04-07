import './globals.css';

export const metadata = {
  title: 'AI転職支援ツール',
  description: 'NOE Theory — 機能値×宗教値で転職を制する',
};

export default function RootLayout({ children }) {
  return (
    <html lang="ja">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
      </head>
      <body>
        {children}
      </body>
    </html>
  );
}
