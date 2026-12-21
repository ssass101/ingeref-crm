import './globals.css';

export const metadata = {
  title: 'Ingeref · CRM',
  description: 'CRM de Ingeref: conversaciones de WhatsApp e Instagram',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }) {
  return (
    <html lang="es-AR" suppressHydrationWarning>
      <head>
        {/* Aplica el tema guardado antes de pintar, para evitar el parpadeo. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var t=localStorage.getItem('ingeref_theme');if(t==='light'||t==='dark')document.documentElement.setAttribute('data-theme',t)}catch(e){}",
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
