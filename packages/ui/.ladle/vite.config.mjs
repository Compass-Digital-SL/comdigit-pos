import tailwindcss from "@tailwindcss/vite";

// The catalogue runs the real Tailwind v4 pipeline so components render exactly
// as the admin shell (T11b) will show them. A plain config object avoids a
// direct dependency on `vite` (provided transitively by Ladle). The target is
// raised to `esnext` because this is a local-only dev catalogue (never shipped),
// which sidesteps an esbuild down-level destructuring-transform limitation.
export default {
  plugins: [tailwindcss()],
  build: { target: "esnext" },
  esbuild: { target: "esnext" },
};
