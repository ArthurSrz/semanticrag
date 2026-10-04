import type { Metadata } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'

const inter = Inter({ subsets: ['latin'] })

const APP_TITLE = process.env.NEXT_PUBLIC_APP_TITLE ?? 'SemanticRag'
const APP_DESCRIPTION = process.env.NEXT_PUBLIC_APP_DESCRIPTION ?? 'Une exploration interactive des connexions infinies entre les livres'

export const metadata: Metadata = {
  title: APP_TITLE,
  description: APP_DESCRIPTION,
  authors: [{ name: 'Arthur Sarazin' }],
  keywords: ['GraphRAG', 'ontologie', 'écoresponsabilité', 'science ouverte', 'Enssib'],
  openGraph: {
    title: APP_TITLE,
    description: APP_DESCRIPTION,
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: APP_TITLE,
    description: APP_DESCRIPTION,
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="fr" className="dark">
      <body className={`${inter.className} min-h-screen bg-srag-dark text-srag-light`}>
        {children}
      </body>
    </html>
  )
}