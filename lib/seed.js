// Starting categories and types. Everything here can be renamed, deleted or added to in the portal.
// Each type is a name, or [name, examples].
export const CATEGORIES = [
  { name: 'Tiles', photo: 'tiles.jpg', groups: {
    'Body & Material': ['Ceramic', 'Vitrified', 'GVT (Glazed Vitrified)', 'PGVT (Polished Glazed Vitrified)', 'Double Charge',
      'Full Body / Homogeneous', 'Soluble Salt (Nano)', 'Porcelain',
      ['Natural Stone', 'Marble, Granite, Kota Stone, Sandstone, Slate, Limestone, Travertine'], 'Terrazzo', 'Cement / Athangudi',
      'Terracotta / Clay', 'Glass', 'Metal / Metallic', 'Quartz / Engineered Stone', 'SPC / LVT (Vinyl)'],
    'Surface Finish': ['High-Gloss / Mirror Polish', 'Satin / Soft Matte', 'Flat Matte', 'Sugar / Lapato', 'Carving / Vein-Tech',
      'Rocker / Rustic', 'Anti-Skid / High-Friction (R10–R12)', 'Punch / Embossed'],
    'Design, Shape & Style': [['Marble-Look', 'Statuario, Botticino, Onyx, Carrara'], 'Wooden Planks', 'Moroccan / Patterned',
      'Subway / Brick', '3D / Elevation / Cladding', ['Mosaic', 'Square, Hex, Penny-Round, Kit-Kat'],
      'Hexagon / Geometric / Chevron / Fish-Scale', 'Highlighter / Poster', 'Bookmatch Slabs', 'Rectified / Joint-Free'],
    'Specialty & Function': ['Parking / Heavy-Duty Pavers', 'Cool Roof / SRI (Solar Reflective)', 'Swimming Pool', 'Tactile / Warning',
      'Acid-Resistant / Industrial', 'Skirting / Border / Step-Riser'],
    'Size & Format': [['Small', '4×4 in, 3×6 in, 1×1 ft'], ['Medium', '1×1.5 ft, 1×2 ft, 2×2 ft'],
      ['Large', '2×4 ft, 2.5×5 ft, 4×4 ft'], ['Big Slabs', '4×6 ft, 4×8 ft, 5×10 ft']],
  } },
  { name: 'Toilets', groups: { 'Toilet Type': ['One-Piece', 'Two-Piece', 'Wall-Hung', 'Floor-Mounted', 'Indian / Squatting Pan', 'Smart Toilet', 'Urinal'] } },
  { name: 'Basins', photo: 'basins.jpg', groups: { 'Basin Type': ['Table-Top', 'Wall-Hung', 'Pedestal', 'Under-Counter', 'Counter-Top', 'Corner'] } },
  { name: 'Faucets', photo: 'faucets.jpg', groups: { 'Faucet Type': ['Pillar Tap', 'Basin Mixer', 'Wall-Mounted Mixer', 'Bib Tap', 'Angle Valve', 'Kitchen Sink Mixer', 'Sensor Tap'] } },
  { name: 'Showers', photo: 'showers.jpg', groups: { 'Shower Type': ['Overhead / Rain Shower', 'Hand Shower', 'Shower Column', 'Diverter', 'Body Jet', 'Shower Enclosure'] } },
  { name: 'Vanities', photo: 'vanities.jpg', groups: { 'Vanity Type': ['Wall-Hung', 'Floor-Standing', 'With Basin', 'Storage Cabinet'] } },
  { name: 'Mirrors & Dressing', photo: 'mirrors.jpg', groups: { 'Mirror Type': ['LED Mirror', 'Plain Mirror', 'Mirror Cabinet', 'Dressing Table'] } },
  { name: 'Others', groups: { 'Type': ['Accessories', 'Adhesive & Grout', 'Pipes & Fittings', 'Miscellaneous'] } },
];
