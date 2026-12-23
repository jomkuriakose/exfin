/**
 * All 348 combinations of two, three and four colours from Sanzo Wada's "Haishoku Sokan" (Japan, 1933-34, six volumes),
 * known in English as "A Dictionary of Color Combinations". The colour values are from the open data set
 * "dictionary-of-colour-combinations" by Matt DesLauriers (MIT), based on work by Dain M. Blodorn Kim.
 * @module
 */
import type { Colour } from './colours';

/** Each colour once: six digits for the colour, and its name. */
const NAMED =
  '004f46Dusky Green;005b8dHelvetia Blue;006eb8Blue;007190Antwarp Blue;00908aLight Porcelain Green;' +
  '00939bPeacock Blue;0093a5Cerulian Blue;009465Dull Viridian Green;00978dBenzol Green;00b49bSea Green;' +
  '051230Deep Indigo;064f6eVandar Poel’s Blue;099197Green Blue;111314Black;112f2cDeep Slate Green;' +
  '12354eDark Tyrian Blue;1a7444Diamine Green;1c4286Deep Lyons Blue;1e0e3fDull Violet Black;' +
  '253122Deep Slate Olive;34454cSlate Color;40456aViolet Blue;42533eBlackish Olive;437742Cossack Green;' +
  '489b6eGreen;4b3317Vandyke Brown;4e1d4cDusky Madder Violet;4f4086Violet;501345Cotinga Purple;' +
  '547076Dark Medici Blue;555832Lincoln Green;59256aRed Violet;5a82b3Olympic Blue;62c6bfVenice Green;' +
  '635a3aDeep Grayish Olive;642d5eViolet Red;644b1eSepia;6450a1Blue Violet;648f7bPistachio Green;' +
  '653514Mars Brown Tobacco;66629cDark Soft Violet;6b7140Olive Green;6d4145Vistoris Lake;6d7e77Andover Green;' +
  '704357Dark Slate Purple;70727cDeep Violet;709390Artemesia Green;713b4cViolet Carmine;71502fPale Raw Umber;' +
  '719470Chromium Green;762c19Madder Brown;78cdd0Calamine Blue;793327Hay’s Russet;7a4456Taupe Brown;' +
  '7c4226Brown;7d133aPansy Purple;802626Pale Burnt Lake;806e4bLight Brownish Olive;80719eDull Blue Violet;' +
  '819238Oil Green;82241fVandyke Red;837e31Olive;84565bPurple Drab;848061Light Grayish Olive;' +
  '84875eKrongbergs Green;87c540Night Green;8b835bDark Citrine;8c4c62Veronia Purple;8fa071Rainette Green;' +
  '96874dBuffy Citrine;96d1aaCobalt Green;97acc8Salvia Blue;986f2dOrange Citrine;9a72aaLight Mauve;' +
  'a1a39aWarm Gray;a2b0adMineral Gray;a36752Sudan Brown;a36aa5Aconite Violet;a5c8d1Light Glaucous Blue;' +
  'a62c37Carmine Red;a6a159Olive Yellow;a72144Red;a7d4e4Pale King’s Blue;a84222Brick Red;a94151Hydrangea Red;' +
  'ab2439Pompeian Red;ab544dOchre Red;ae5224Burnt Sienna;afd472Yellow Green;b09f36Citrine;b2b73eCitron Yellow;' +
  'b4cdc2Glaucous Green;b59392Light Brown Drab;b5b1d8Grayish Lavender A;b5deccTurquoise Green;' +
  'b6bfc1Neutral Gray;b71f57Pomegranite Purple;b73f74Rosolanc Purple;b7c2a9Dark Greenish Glaucous;b984afLilac;' +
  'bb7125Raw Sienna;bc892bKhaki;bce4e5Nile Blue;bf5892Eupatorium Purple;c0a9b3Grayish Lavender B;' +
  'c16b27Orange Rufous;c19f2cSulphine Yellow;c1c494Olive Buff;c27544Cinnamon Rufous;c2ae93Ecru;' +
  'c53c69Indian Lake;c55347Etruscan Red;c56127Vinaceous Tawny;c59f6bMaple;c5a56eIsabella Color;' +
  'c7d14fLight Green Yellow;ca92a8Laelia Pink;cab356Pyrite Yellow;cb2f43Scarlet;cc1236Carmine;d1b0a7Fawn;' +
  'd46d7aOld Rose;d6b43eOlive Ocher;d8a37bOchraceous Salmon;d96629English Red;da525dEugenia Red B;' +
  'dd4027Red Orange;e0b3b6Cameo Pink;e2625eEugenia Red A;e2b540Yellow Ocher;e31f26Spectrum Red;' +
  'eb5324Jasper Red;ebd3a2Ivory Buff;eea78cVinaceous Cinnamon;eeb480Pinkish Cinnamon;f15a30Peach Red;' +
  'f27291Spinel Red;f37420Orange;f37f94Eosine Pink;f3a257Golden Yellow;f48067Grenadine Pink;f58e84Coral Red;' +
  'f5ecc2Sulpher Yellow;f68c50Apricot Orange;f6917eFresh Color;f8b6baCorinthian Pink;f8ed43Lemon Yellow;' +
  'f99d1bYellow Orange;f9c1ceHermosa Pink;fbe6a0Naples Yellow;fcb315Orange Yellow;fcc79bLight Pinkish Cinnamon;' +
  'fdbf68Cream Yellow;fdc57eCinnamon Buff;fdd4bdSeashell Pink;ffdd00Apricot Yellow;ffefaePale Lemon Yellow;' +
  'fff200Yellow;ffffffWhite';
/** Each combination in the order of the book. Two characters, a number in base 36, stand for one colour. */
const LIST =
  '3g06 0f43 4c2s 0v36 0n0b 0a3w 2j3t 302l 1m0z 1u30 233o 0c36 2s1v 453s 2l08 2a1o 3h09 0q3c 1t13 381f 3w09 ' +
  '0h4d 2149 1v10 332u 1c3v 410k 0a1e 1z1s 232d 4c3i 1t3f 2s0k 3u2n 272k 2y2m 0v2b 0g0h 3b01 342i 1u1f 0r3l ' +
  '2541 0w04 4a42 3t0d 2w33 2p01 2a02 0q3o 0227 0d3y 430q 0826 3d4e 2w0r 1h0k 091g 2h3u 0f4c 0s37 0d4d 1606 ' +
  '2514 2y1f 153e 0f0w 4d2k 0d22 0u2s 3f2d 2a3y 1w1c 0c2m 2a0l 4c22 3h0b 0x3q 0c1e 3y21 3v22 1g0q 0l2z 4a0e ' +
  '0334 2s09 2i41 024a 430l 253u 162x 3x08 262h 003o 1g0i 1p3l 4133 1e0l 4c06 1x1m 0h3j 3o2x 0q30 3y27 3j1d ' +
  '0i03 1r4b 3u2b 4c0m 1i0p 4c2g 0d3w 4a0p 0346 453r 113j 3b0d 0p3l 0f26 3j2d 0u3f1i 08483b 3x1h42 283l1k ' +
  '063c0l 3l0h3o 491214 0x2141 2t1z4b 270r2s 3g052s 2h3v3y 091o2h 3u210v 1z3y0n 0v3a07 331249 3v0x42 2n0a1z ' +
  '3v0k03 3t0f2g 2c1z2y 22022r 3t0d2p 0i1i2i 2t0g0y 2m1o3s 46063e 0e3t3e 4a2i2j 430b3y 33261g 3u462i 3b4d02 ' +
  '083n0a 0r3e1y 1j3e0w 301t42 1f2t2l 0t1c2y 3q011i 1w3d2r 2m034b 460r3i 163s3j 3w450e 2a310b 0b421v 41224c ' +
  '2p460v 432j1k 030v30 421e2m 1h2w41 2z3q11 1f444a 1x1k2l 263o0c 3i0h3v 212n49 0s0r27 0p2s0a 1v0v19 1r3o3s ' +
  '4c2k33 1g023f 2w0125 1y1w1z 0x420j 0d3g3o 022k3l 48190p 04453w 3n0w4a 3s4c2n 2i112a 143u2n 0o4b2f 0h2e1l ' +
  '2z271d 1p3w1y 1y0k2m 3p0u4c 2p2630 3p1k0r 41303v 0d2j24 0c3y03 431z3o 420u49 0a3z28 201z2d 4b2a3p 243o0r ' +
  '2v4802 3n0d0o 1k3f0g 192l01 3n001d 252o3f 0d272n 433l2x 2k3f2m 0t3s1h 18003b 0r4816 062644 272n4c 2n0j3v ' +
  '3w2m1y 1g3j0w 0a3b3q 0l271x 2a1c49 433o2w 1q0h2t 271z1e 220s3f 2k2j39 40064d 3i0t4c36 3u0g2f0d 2s153o0k ' +
  '2k033417 1n0k0f27 2b413y49 2s080h4b 2l2t3u18 3e0t1g31 393r092u 290g0k4d 3h2y0c2s 3z420s0k 381p3y41 1f0d392s ' +
  '0d3t3p07 023m2546 3q1p1k03 0c224201 3d092j3p 22294c1f 3o3h0n2h 3q0k2f2m 41063i2q 283d0i4b 3m3o1w08 02430848 ' +
  '0j2k2u2s 251k2s0d 3y3h150n 1y0e2o0c 1z2m3t4c 1j2n4424 1u213r0w 33311e1h 4a0d3u2g 3s0i1p2p 3e000n48 2s0f3p31 ' +
  '0u1h3h38 03084c1y 2r351y3h 1k1d0x2e 3k094b00 2k3r2f2m 46052f0l 2a3u391f 431h100d 0i420l37 0u164c1y 1f1y0937 ' +
  '4c313q36 2s2m1a0o 0n481z3y 484d0i02 1c3f3y0k 2f430l15 423r2s0d 1n3p0332 1f483w2m 3m3o251w 4831032u 453r2n0j ' +
  '08481u1g 3q4b2m2i 072u0842 0s2l3b25 3g3c1y3a 3v3z0b0l 1p3q0j3y 2d2q4837 2f1a0143 3b0d0g4d 0q0h3u1g 3v2v3y3w ' +
  '0v1o070r 2m474231 1l0e000m 4b432s0n 1n3x263y 3y1z2k0j 112v2b3m 492i0d1e 2d250w2n 0e453h3l 1t3y3r2g 313u2w2s ' +
  '2b043z0p 0k482w0s 2u1z2z0c 210r320i 0j003x3a 1y422f02 1p032g4a 1o0k430r 1g3u4c0m 161b0d38 462w0027 3g3f0l26 ' +
  '3r090d2n 0n260j3w 0j484120 3o0y0b2f 25490d0h 111g2u0x 372p172m 09012r28 0s0n0j2z';

/** The colours of the book. */
export const WADA: Colour[] = NAMED.split(';').map(c => ({ hex: `#${c.slice(0, 6)}`, name: c.slice(6) }));
/** The combinations, as they are printed: number 1 is at place 0. */
export const COMBINATIONS: Colour[][] = LIST.split(' ').map(c => c.match(/../g)!.map(n => WADA[parseInt(n, 36)]));
