/**
 * Polices de toute la plateforme, d'après la charte Elite Experience
 * (eliteexperience-group.com) : Cormorant pour les titres, Inter pour le
 * texte. Versions variables : toutes les graisses intermédiaires du site
 * (450, 550…) existent vraiment, sans graisse simulée.
 *
 * Exposées en variables CSS (--police-titre, --police-texte), posées sur
 * <html> par le layout racine et lues par src/app/globals.css.
 */

import { Cormorant, Inter } from "next/font/google";

export const cormorant = Cormorant({
  subsets: ["latin"],
  style: ["normal", "italic"],
  variable: "--police-titre",
  display: "swap",
});

export const inter = Inter({
  subsets: ["latin"],
  variable: "--police-texte",
  display: "swap",
});
