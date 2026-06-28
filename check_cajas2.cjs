const mongoose = require('mongoose');
(async () => {
  await mongoose.connect('mongodb://localhost:27017/restaurante');
  const col = mongoose.connection.db.collection('cierres');

  const abiertas = await col.find({ cerrado: false }).sort({ createdAt: -1 }).toArray();
  console.log('=== CAJAS ABIERTAS (cerrado:false):', abiertas.length, '===');
  abiertas.forEach((d, i) => {
    console.log(`#${i+1} _id=${d._id} fecha=${d.fecha} cajaInicial=${d.cajaInicial} retiros=${(d.retiros||[]).length} ingresos=${(d.ingresos||[]).length} totalGeneral=${d.totalGeneral} createdAt=${d.createdAt}`);
  });

  console.log('\n=== ULTIMAS 5 CAJAS CERRADAS (mas recientes) ===');
  const cerradas = await col.find({ cerrado: true }).sort({ createdAt: -1 }).limit(5).toArray();
  cerradas.forEach((d, i) => {
    console.log(`#${i+1} _id=${d._id} fecha=${d.fecha} cajaInicial=${d.cajaInicial} retiros=${(d.retiros||[]).length} ingresos=${(d.ingresos||[]).length} totalGeneral=${d.totalGeneral}`);
    if ((d.retiros||[]).length) console.log('     retiros:', JSON.stringify(d.retiros));
    if ((d.ingresos||[]).length) console.log('     ingresos:', JSON.stringify(d.ingresos));
  });

  await mongoose.disconnect();
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
