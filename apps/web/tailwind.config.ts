import type { Config } from 'tailwindcss';
import defaultTheme from 'tailwindcss/defaultTheme';

const config: Config = {
  darkMode: 'class',
  content: [
    './src/**/*.{ts,tsx}',
    '../../packages/ui/src/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-pretendard)', ...defaultTheme.fontFamily.sans],
      },
      colors: {
        campfire: {
          50: '#fff7ed',
          100: '#ffedd5',
          200: '#fed7aa',
          300: '#fdba74',
          400: '#fb923c',
          500: '#f97316',
          600: '#ea580c',
          700: '#c2410c',
          800: '#9a3412',
          900: '#7c2d12',
        },
        background: 'rgb(var(--background) / <alpha-value>)',
        surface: 'rgb(var(--surface) / <alpha-value>)',
        canvas: 'rgb(var(--canvas) / <alpha-value>)',
        'surface-raised': 'rgb(var(--surface-raised) / <alpha-value>)',
        border: 'rgb(var(--border) / <alpha-value>)',
        foreground: 'rgb(var(--foreground) / <alpha-value>)',
        'muted-foreground': 'rgb(var(--muted-foreground) / <alpha-value>)',
        hover: 'rgb(var(--hover) / <alpha-value>)',
        'surface-hover': 'rgb(var(--surface-hover) / <alpha-value>)',
        'surface-active': 'rgb(var(--surface-active) / <alpha-value>)',
        'surface-panel': 'rgb(var(--surface-panel) / <alpha-value>)',
        'border-strong': 'rgb(var(--border-strong) / <alpha-value>)',
        'foreground-strong': 'rgb(var(--foreground-strong) / <alpha-value>)',
        'subtle-foreground': 'rgb(var(--subtle-foreground) / <alpha-value>)',
        'faint-foreground': 'rgb(var(--faint-foreground) / <alpha-value>)',
        'hover-foreground': 'rgb(var(--hover-foreground) / <alpha-value>)',
        'foreground-bright': 'rgb(var(--foreground-bright) / <alpha-value>)',
        control: 'rgb(var(--control) / <alpha-value>)',
        'control-strong': 'rgb(var(--control-strong) / <alpha-value>)',
        'input-bg': 'rgb(var(--input-bg) / <alpha-value>)',
        popover: 'rgb(var(--popover) / <alpha-value>)',
        'code-bg': 'rgb(var(--code-bg) / <alpha-value>)',
        'code-fg': 'rgb(var(--code-fg) / <alpha-value>)',
        modal: 'rgb(var(--modal) / <alpha-value>)',
        'modal-deep': 'rgb(var(--modal-deep) / <alpha-value>)',
      },
      fontSize: {
        '2xs': ['0.625rem', { lineHeight: '0.875rem' }],  // 10px
        'xs-plus': ['0.6875rem', { lineHeight: '1rem' }], // 11px
        'sm-minus': ['0.8125rem', { lineHeight: '1.25rem' }], // 13px
      },
      animation: {
        'fade-in': 'fadeIn 0.2s ease-out',
        'slide-up': 'slideUp 0.2s ease-out',
        'slide-up-sheet': 'slideUpSheet 0.28s cubic-bezier(0.32,0.72,0,1)',
        // 네이티브 push식 — 우측에서 좌측으로 슬라이드 인(모바일 풀스크린 스레드 등)
        'slide-in-right': 'slideInRight 0.28s cubic-bezier(0.32,0.72,0,1)',
        'dot-bounce': 'dotBounce 1.4s ease-in-out infinite',
        // 멘션/DM 인앱 토스트 — 우측에서 슬라이드인(등장) / 오른쪽으로 빠지며 페이드아웃(사라짐)
        'mention-toast-in': 'mentionToastIn 0.22s ease-out',
        'mention-toast-out': 'mentionToastOut 0.18s ease-in forwards',
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        mentionToastIn: {
          '0%': { opacity: '0', transform: 'translateX(16px)' },
          '100%': { opacity: '1', transform: 'translateX(0)' },
        },
        mentionToastOut: {
          '0%': { opacity: '1', transform: 'translateX(0)' },
          '100%': { opacity: '0', transform: 'translateX(16px)' },
        },
        slideUp: {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        slideUpSheet: {
          '0%': { transform: 'translateY(100%)' },
          '100%': { transform: 'translateY(0)' },
        },
        slideInRight: {
          '0%': { transform: 'translateX(100%)' },
          '100%': { transform: 'translateX(0)' },
        },
        dotBounce: {
          '0%, 80%, 100%': { transform: 'scale(0)' },
          '40%': { transform: 'scale(1)' },
        },
      },
    },
  },
  plugins: [],
};

export default config;
