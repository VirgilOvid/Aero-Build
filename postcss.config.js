export default {
  plugins: {
    tailwindcss: {
      content: ["./*.{tsx,jsx}"],
      // A tap on a touch screen would otherwise leave the hover style behind.
      future: { hoverOnlyWhenSupported: true },
    },
    autoprefixer: {},
  },
};
