import { readdirSync } from "node:fs";

/**
 * Photos joueurs présentes au build (cf. `resolvePhoto` dans lib/data.ts).
 * Calculé ici plutôt qu'à l'exécution pour ne pas embarquer /public dans les
 * fonctions serveur. En dev : redémarrer `npm run dev` après ajout d'une photo.
 */
function listPlayerPhotos() {
  try {
    return readdirSync("public/players")
      .filter((f) => /\.(png|jpe?g|webp)$/i.test(f))
      .map((f) => `/players/${f}`);
  } catch {
    return [];
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    // Boutique : drivers Postgres chargés tels quels par Node. PGlite (base
    // embarquée) ne sert qu'en local : exclu des fonctions déployées (27 Mo).
    serverComponentsExternalPackages: ["pg", "@electric-sql/pglite"],
    // Photos de l'export fournisseur, lues sur le disque par la fonction.
    outputFileTracingIncludes: { "/api/admin/boutique/export": ["./data/fournisseur/*.jpg"] },
    outputFileTracingExcludes: { "*": ["node_modules/@electric-sql/**"] },
  },
  env: {
    PLAYER_PHOTOS: JSON.stringify(listPlayerPhotos()),
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "*.public.blob.vercel-storage.com",
      },
    ],
  },
};

export default nextConfig;
