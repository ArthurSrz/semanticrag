/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  darkMode: 'class',
  theme: {
    // Constitution Principle VIII: Mobile-First Responsive Breakpoints
    screens: {
      'xs': '375px',      // Small phones
      'sm': '640px',      // Large phones
      'md': '768px',      // Tablets
      'lg': '1024px',     // Desktop
      'xl': '1280px',     // Large desktop
      '2xl': '1536px',    // Extra large
    },
    extend: {
      colors: {
        // Palette de la page Ontologie, pilotee par le theme (voir globals.css).
        stone: {
          50: 'rgb(var(--stone-50) / <alpha-value>)',
          100: 'rgb(var(--stone-100) / <alpha-value>)',
          200: 'rgb(var(--stone-200) / <alpha-value>)',
          300: 'rgb(var(--stone-300) / <alpha-value>)',
          400: 'rgb(var(--stone-400) / <alpha-value>)',
          500: 'rgb(var(--stone-500) / <alpha-value>)',
          600: 'rgb(var(--stone-600) / <alpha-value>)',
          700: 'rgb(var(--stone-700) / <alpha-value>)',
          800: 'rgb(var(--stone-800) / <alpha-value>)',
          900: 'rgb(var(--stone-900) / <alpha-value>)',
          950: 'rgb(var(--stone-950) / <alpha-value>)',
        },
        'srag-dark': '#0a0a0a',
        'srag-light': '#f5f5f5',
        'srag-accent': '#7dd3fc',
        'srag-secondary': '#2a2a2a',
        'srag-muted': '#666666',
        'srag-dark-hover': '#1a1a1a',
        'srag-light-muted': '#a0a0a0',
        'srag-border': '#333333',
      },
      fontFamily: {
        'srag': ['Cormorant Garamond', 'Georgia', 'serif'],
      },
      fontSize: {
        // Mobile-first responsive typography (min 16px body)
        'display': ['2.5rem', { lineHeight: '1.2', fontWeight: '300' }],
        'display-mobile': ['1.75rem', { lineHeight: '1.2', fontWeight: '300' }],
        'h1': ['2rem', { lineHeight: '1.3', fontWeight: '400' }],
        'h1-mobile': ['1.5rem', { lineHeight: '1.3', fontWeight: '400' }],
        'h2': ['1.5rem', { lineHeight: '1.4', fontWeight: '500' }],
        'h2-mobile': ['1.25rem', { lineHeight: '1.4', fontWeight: '500' }],
        'h3': ['1.25rem', { lineHeight: '1.4', fontWeight: '500' }],
        'h3-mobile': ['1.125rem', { lineHeight: '1.4', fontWeight: '500' }],
        'body': ['1rem', { lineHeight: '1.6' }],      // 16px minimum
        'body-sm': ['0.875rem', { lineHeight: '1.5' }], // 14px for secondary
      },
      borderRadius: {
        'srag-sm': '4px',
        'srag-md': '8px',
        'srag-lg': '12px',
      },
      boxShadow: {
        'srag-sm': '0 1px 2px rgba(0,0,0,0.3)',
        'srag-md': '0 4px 6px rgba(0,0,0,0.4)',
        'srag-lg': '0 10px 15px rgba(0,0,0,0.5)',
      },
      // Touch-friendly spacing (Constitution Principle VIII: 44x44px touch targets)
      spacing: {
        'touch': '44px',        // Minimum touch target size
        'touch-sm': '36px',     // Smaller touch target (with padding)
      },
      minWidth: {
        'touch': '44px',
      },
      minHeight: {
        'touch': '44px',
      },
    },
  },
  plugins: [],
}