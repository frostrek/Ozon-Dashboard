import { Suspense } from 'react';
import { Inter } from 'next/font/google';
import './globals.css';
import AppSidebar from './AppSidebar';
import TopProgressBar from './components/TopProgressBar';
import { getServerSession } from '../lib/rbac';

const inter = Inter({ subsets: ['latin'], display: 'swap' });

export const metadata = {
  title: 'Ozon Fulfillment Dashboard',
  description: 'Manage Multiple Ozon Accounts',
};

export default async function RootLayout({ children }) {
  const session = await getServerSession();
  const signedIn = Boolean(session);
  const sidebarSession = session
    ? {
        name: session.name,
        email: session.email,
        role: session.role,
        isAdmin: session.isAdmin,
        permissions: session.permissions,
      }
    : null;

  return (
    <html lang="en">
      <body className={inter.className}>
        <Suspense fallback={null}>
          <TopProgressBar />
        </Suspense>
        {signedIn ? (
          <div className="layout">
            <AppSidebar session={sidebarSession} />

            <main className="main-content">
              <div className="content-area">
                {children}
              </div>
            </main>
          </div>
        ) : children}
      </body>
    </html>
  );
}
