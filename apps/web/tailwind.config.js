export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          DEFAULT: '#14243A',
          deep: '#0E1B2D',
          soft: '#1F3452',
          muted: '#2B4466',
        },
        ivory: {
          DEFAULT: '#F7F4ED',
          subtle: '#FBF9F5',
          warm: '#EFEBE1',
        },
        gold: {
          DEFAULT: '#B69A5A',
          light: '#D2BC84',
          soft: '#F4EDE0',
          dark: '#7A622D',
        },
        paper: '#F7F4ED',
        ink: {
          DEFAULT: '#202B38',
          secondary: '#6B7280',
          muted: '#5A626E',
        },
        line: {
          DEFAULT: '#E4DFD4',
          strong: '#D5CEC0',
          subtle: '#EDE9DF',
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'sans-serif',
        ],
        serif: ['"Source Serif 4"', 'Georgia', '"Times New Roman"', 'serif'],
      },
      borderRadius: {
        card: '12px',
        control: '8px',
        modal: '14px',
      },
      boxShadow: {
        surface: '0 1px 2px rgba(20, 36, 58, 0.04), 0 4px 12px rgba(20, 36, 58, 0.03)',
        elevated: '0 6px 20px rgba(20, 36, 58, 0.08)',
        modal: '0 20px 56px rgba(14, 27, 45, 0.24)',
      },
    },
  },
  plugins: [],
};
