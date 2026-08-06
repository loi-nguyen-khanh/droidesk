/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        mac: {
          bg: '#1e1e1e',
          sidebar: '#252526',
          border: '#333333',
          accent: '#007acc',
          hover: '#2a2d2e',
          card: '#2d2d2d'
        }
      }
    },
  },
  plugins: [],
}
