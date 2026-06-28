const mongoose = require('mongoose');
(async () => {
  await mongoose.connect('mongodb://localhost:27017/restaurante');
  const docs = await mongoose.connection.db.collection('cierres')
    .find({ cerrado: false }).sort({ createdAt: -1 }).toArray();
  console.log('Documentos abiertos (cerrado:false):', docs.length);
  docs.forEach((d, i) => {
    console.log(`#${i+1} _id=${d._id} fecha=${d.fecha} cajaInicial=${d.cajaInicial} retiros=${(d.retiros||[]).length} ingresos=${(d.ingresos||[]).length} createdAt=${d.createdAt}`);
  });
  await mongoose.disconnect();
})().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
