// Hámörk móttökunnar. Í sérstakri einingu því Workers-keyrslan tekur aðeins við föllum og klösum sem nefndum
// útflutningi úr aðaleiningunni (src/index.js), ekki tölum; prófin lesa hámörkin héðan.
export const MB = 1024 * 1024;
export const MEST_SKRA = 90 * MB; // Cloudflare tekur við allt að 100 MB í einni beiðni
export const MEST_ALLS = 300 * MB;
export const MEST_SKRAR = 8;
export const KLST_HAMARK = 6; // innsendingar frá sama stað á klukkustund
