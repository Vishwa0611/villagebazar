import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return { name: "Village Kart", short_name: "Village Kart", start_url: "/", display: "standalone", background_color: "#f8fafc", theme_color: "#059669", description: "Shop local, delivered home." };
}
