const mongoose = require('mongoose');
(async () => {
  await mongoose.connect('mongodb://localhost:27017/restaurante');
  const col = mongoose.connection.db.collection('productos');
  const items = await col.find({ nombre: /cheddar/i }).toArray();
  console.log('Productos con "cheddar":', items.length);
  items.forEach(p => {
    const n = p.nombre;
    // Mostrar cada char code para detectar caracteres invisibles
    const codes = [...n].map(c => c.charCodeAt(0));
    const tieneRaro = codes.some(c => c === 160 || c === 8203 || c === 65279 || (c === 32 && false));
    const dobleEspacio = /\s{2,}/.test(n);
    console.log(`  nombre="${n}" | categoria=${p.categoria} | len=${n.length} | dobleEspacio=${dobleEspacio} | nbsp/invisible=${tieneRaro}`);
    console.log(`    charCodes:`, JSON.stringify(codes));
  });
  await mongoose.disconnect();
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
