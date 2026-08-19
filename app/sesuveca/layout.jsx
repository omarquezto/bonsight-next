import './sesuveca.css';

export const metadata = {
  title: 'SESUVECA · Gestión de proyectos',
  description: 'Registro de experimentos y seguimiento de proyectos.',
  robots: 'noindex, nofollow',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

export default function SesuvecaLayout({ children }) {
  return <div className="sv-root">{children}</div>;
}
