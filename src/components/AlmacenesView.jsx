import React, { useState, useEffect, useCallback } from 'react';
import { db } from '../firebase';
import {
  collection,
  addDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
} from 'firebase/firestore';
import * as XLSX from 'xlsx-js-style';
import {
  Plus,
  AlertTriangle,
  Clock,
  Download,
  Save,
} from 'lucide-react';
import styles from './AlmacenesView.module.css';

const AlmacenesView = ({ usuarioLogueado, tienePermiso }) => {
  const [archivo, setArchivo] = useState(null);
  const [nombreArchivo, setNombreArchivo] = useState('');
  const [filas, setFilas] = useState([]);
  const [errores, setErrores] = useState({});
  const [cargando, setCargando] = useState(false);
  const [importaciones, setImportaciones] = useState([]);
  const [mostrarVistaPrevia, setMostrarVistaPrevia] = useState(false);
  const [filaSeleccionada, setFilaSeleccionada] = useState(null);

  const ALIASES = {
    tracking: ['tracking', 'n° tracking', 'numero tracking', 'número de tracking', 'n tracking', 'ntracking', 'cod tracking', 'cod_tracking'],
    almacen: ['almacén', 'almacen', 'alma', 'n° almacén', 'numero almacen'],
    proveedor: ['proveedor', 'proveedur', 'distribuidor', 'supplier'],
    fechaCompra: ['fecha compra', 'fecha_compra', 'compra', 'fecha de compra'],
    fechaLlegada: ['fecha llegada estimada', 'fecha_estimada_llegada', 'llegada estimada', 'fecha llegada', 'eta'],
    marca: ['marca'],
    modelo: ['modelo'],
    serial: ['serial', 's/n', 'n° serie', 'numero de serie', 'serie'],
    cantidad: ['cantidad', 'cant', 'qty'],
    precioCosto: ['precio costo', 'costo', 'precio_costo', 'costo unitario'],
    observaciones: ['observaciones', 'observacion', 'notas', 'comentario'],
  };

  const obtenerValor = (fila, claves) => {
    for (const clave of claves) {
      const coincidencia = Object.keys(fila).find(
        (k) => String(k).trim().toLowerCase() === clave.toLowerCase()
      );
      if (coincidencia) return fila[coincidencia];
    }
    return '';
  };

  const normalizarFila = (fila) => ({
    numeroTracking: String(obtenerValor(fila, ALIASES.tracking) || '').trim(),
    almacen: String(obtenerValor(fila, ALIASES.almacen) || '').trim(),
    proveedor: String(obtenerValor(fila, ALIASES.proveedor) || '').trim(),
    fechaCompra: String(obtenerValor(fila, ALIASES.fechaCompra) || '').trim(),
    fechaEstimadaLlegada: String(
      obtenerValor(fila, ALIASES.fechaLlegada) || ''
    ).trim(),
    marca: String(obtenerValor(fila, ALIASES.marca) || '').trim(),
    modelo: String(obtenerValor(fila, ALIASES.modelo) || '').trim(),
    serial: String(obtenerValor(fila, ALIASES.serial) || '').trim(),
    cantidad: Number(obtenerValor(fila, ALIASES.cantidad) || 1) || 1,
    precioCosto: Number(obtenerValor(fila, ALIASES.precioCosto) || 0) || 0,
    observaciones: String(obtenerValor(fila, ALIASES.observaciones) || '').trim(),
  });

  const validarFila = (fila, index) => {
    const errs = [];
    if (!fila.numeroTracking) errs.push('Tracking requerido');
    if (!fila.almacen) errs.push('Almacén requerido');
    if (!fila.fechaEstimadaLlegada) errs.push('Fecha estimada de llegada requerida');
    if (isNaN(fila.cantidad) || fila.cantidad <= 0) errs.push('Cantidad inválida');
    if (isNaN(fila.precioCosto) || fila.precioCosto < 0) errs.push('Precio costo inválido');
    return errs;
  };

  useEffect(() => {
    const q = query(
      collection(db, 'ingresos_almacen'),
      orderBy('fechaRegistro', 'desc')
    );
    const unsub = onSnapshot(q, (snap) => {
      setImportaciones(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    return () => unsub();
  }, []);

  const manejarArchivo = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!['xlsx', 'xls', 'csv'].includes(ext)) {
      alert('❌ Formato no válido. Usa .xlsx, .xls o .csv');
      return;
    }
    setArchivo(file);
    setNombreArchivo(file.name);
    setFilas([]);
    setErrores({});
    setMostrarVistaPrevia(false);

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const buffer = evt.target.result;
        const libro = XLSX.read(buffer, { type: 'array' });
        const hoja = libro.Sheets[libro.SheetNames[0]];
        const datosCrudos = XLSX.utils.sheet_to_json(hoja, { defval: '' });

        const normalizadas = datosCrudos.map(normalizarFila);
        const erroresNuevos = {};
        normalizadas.forEach((f, i) => {
          const e = validarFila(f, i);
          if (e.length > 0) erroresNuevos[i] = e;
        });

        setFilas(normalizadas);
        setErrores(erroresNuevos);
        setMostrarVistaPrevia(true);
      } catch (error) {
        console.error('Error al leer Excel:', error);
        alert('❌ No se pudo leer el archivo Excel.');
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const descargarPlantilla = () => {
    const encabezados = [
      'TRACKING',
      'ALMACÉN',
      'PROVEEDOR',
      'FECHA COMPRA',
      'FECHA LLEGADA ESTIMADA',
      'MARCA',
      'MODELO',
      'SERIAL',
      'CANTIDAD',
      'PRECIO COSTO',
      'OBSERVACIONES',
    ];

    const wb = XLSX.utils.book_new();
    // Plantilla en blanco: solo encabezados + filas vacías con formato (casillas)
    const ws = XLSX.utils.aoa_to_sheet([
      encabezados,
      ...Array(6).fill(null).map(() => encabezados.map(() => '')),
    ]);

    const delgado = { style: 'thin', color: { rgb: '9CA3AF' } };
    const borde = { top: delgado, bottom: delgado, left: delgado, right: delgado };

    const estiloEncabezado = {
      font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 11 },
      fill: { fgColor: { rgb: '374151' }, patternType: 'solid' },
      border: borde,
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    };

    const estiloCelda = {
      font: { sz: 11, color: { rgb: '111827' } },
      border: borde,
      alignment: { horizontal: 'center', vertical: 'center' },
    };

    const ref = ws['!ref'] || 'A1:K1';
    const rango = XLSX.utils.decode_range(ref);
    for (let r = rango.s.r; r <= rango.e.r; r++) {
      for (let c = rango.s.c; c <= rango.e.c; c++) {
        const dir = XLSX.utils.encode_cell({ r, c });
        const celda = ws[dir] || { t: 's', v: '' };
        if (!ws[dir]) ws[dir] = celda;
        celda.s = r === 0 ? estiloEncabezado : estiloCelda;
      }
    }

    ws['!cols'] = [
      { wch: 16 }, { wch: 12 }, { wch: 22 }, { wch: 16 }, { wch: 20 },
      { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 10 }, { wch: 14 }, { wch: 22 },
    ];

    XLSX.utils.book_append_sheet(wb, ws, 'Plantilla en blanco');
    XLSX.writeFile(wb, 'Plantilla_Importacion_Almacenes.xlsx');
  };

  const importarFilas = async () => {
    const filasValidas = filas.filter((_, i) => !errores[i]);
    if (filasValidas.length === 0) {
      alert('⚠️ No hay filas válidas para importar. Corrige los errores marcados.');
      return;
    }

    setCargando(true);
    try {
      let importados = 0;
      for (const fila of filasValidas) {
        const costoTotal = fila.cantidad * fila.precioCosto;
        await addDoc(collection(db, 'ingresos_almacen'), {
          numeroTracking: fila.numeroTracking,
          almacen: fila.almacen,
          proveedor: fila.proveedor,
          fechaCompra: fila.fechaCompra,
          fechaEstimadaLlegada: fila.fechaEstimadaLlegada,
          fechaLlegadaReal: null,
          estado: 'PENDIENTE',
          equipos: [
            {
              marca: fila.marca,
              modelo: fila.modelo,
              serial: fila.serial,
              cantidad: fila.cantidad,
              precioCostoUnitario: fila.precioCosto,
            },
          ],
          costoTotal,
          responsable: usuarioLogueado?.nombre || 'Sistema',
          fechaRegistro: serverTimestamp(),
          archivoOrigen: nombreArchivo,
          observaciones: fila.observaciones,
        });
        importados++;
      }
      alert(`✅ Se importaron ${importados} ingreso(s) correctamente.`);
      setArchivo(null);
      setNombreArchivo('');
      setFilas([]);
      setErrores({});
      setMostrarVistaPrevia(false);
      setFilaSeleccionada(null);
    } catch (error) {
      console.error('Error al importar:', error);
      alert('❌ Error al importar los datos: ' + error.message);
    } finally {
      setCargando(false);
    }
  };

  const obtenerColorEstado = (estado) => {
    switch (estado) {
      case 'PENDIENTE': return '#f59e0b';
      case 'EN_TRANSITO': return '#3b82f6';
      case 'LLEGADO': return '#10b981';
      case 'CANCELADO': return '#ef4444';
      default: return '#94a3b8';
    }
  };

  const etiquetaEstado = (estado) => {
    switch (estado) {
      case 'PENDIENTE': return 'Pendiente';
      case 'EN_TRANSITO': return 'En tránsito';
      case 'LLEGADO': return 'Llegado';
      case 'CANCELADO': return 'Cancelado';
      default: return estado;
    }
  };

  const cambiarEstado = async (id, nuevoEstado) => {
    if (!window.confirm(`¿Marcar este ingreso como ${nuevoEstado}?`)) return;
    try {
      const { doc: fsDoc, updateDoc } = await import('firebase/firestore');
      const data = { estado: nuevoEstado };
      if (nuevoEstado === 'LLEGADO') {
        data.fechaLlegadaReal = new Date().toLocaleDateString('es-PE');
      }
      await updateDoc(fsDoc(db, 'ingresos_almacen', id), data);
    } catch (error) {
      console.error('Error al cambiar estado:', error);
      alert('❌ No se pudo actualizar el estado.');
    }
  };

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.headerLeft}>
          <Plus size={26} />
          <h1>ALMACENES</h1>
          <p>Importación de compras de almacenes mediante Excel</p>
        </div>
        <div className={styles.headerActions}>
          <button
            className={styles.btn}
            onClick={descargarPlantilla}
            title="Descargar plantilla en blanco"
          >
            <Download size={18} /> Plantilla en blanco
          </button>
        </div>
      </header>

      <section className={styles.uploadSection}>
        <div className={styles.dropZone} onClick={() => document.getElementById('input-excel').click()}>
          <Plus size={34} />
          <p>
            <span>Haz clic para seleccionar archivo</span>
            <span className={styles.hint}> (.xlsx · .xls · .csv)</span>
          </p>
          <input
            id="input-excel"
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={manejarArchivo}
            style={{ display: 'none' }}
          />
        </div>

        {archivo && (
          <div className={styles.archivoInfo}>
            <span>📄 {nombreArchivo}</span>
            <button
              className={styles.btnCancel}
              onClick={() => {
                setArchivo(null);
                setNombreArchivo('');
                setFilas([]);
                setErrores({});
                setMostrarVistaPrevia(false);
              }}
            >
              Cambiar
            </button>
          </div>
        )}
      </section>

      {mostrarVistaPrevia && filas.length > 0 && (
        <section className={styles.previewSection}>
          <div className={styles.previewHeader}>
            <h2>Vista previa ({filas.length} fila(s))</h2>
            <button
              className={styles.btnImport}
              disabled={cargando}
              onClick={importarFilas}
            >
              {cargando ? (
                <>
                  <Clock size={18} /> Importando...
                </>
              ) : (
                <>
                  <Save size={18} /> Importar a Almacenes
                </>
              )}
            </button>
          </div>

          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Tracking</th>
                  <th>Almacén</th>
                  <th>Proveedor</th>
                  <th>Fecha Compra</th>
                  <th>Fecha Llegada Est.</th>
                  <th>Marca</th>
                  <th>Modelo</th>
                  <th>Serial</th>
                  <th>Cant.</th>
                  <th>Precio Costo</th>
                  <th>Estado fila</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((fila, index) => {
                  const filaErrores = errores[index] || [];
                  const valida = filaErrores.length === 0;
                  return (
                    <tr
                      key={index}
                      className={`${styles.fila} ${!valida ? styles.filaInvalida : ''}`}
                    >
                      <td>{index + 1}</td>
                      <td className={valida ? styles.celdaOk : styles.celdaError}>
                        {fila.numeroTracking || '—'}
                      </td>
                      <td>{fila.almacen || '—'}</td>
                      <td>{fila.proveedor || '—'}</td>
                      <td>{fila.fechaCompra || '—'}</td>
                      <td>{fila.fechaEstimadaLlegada || '—'}</td>
                      <td>{fila.marca || '—'}</td>
                      <td>{fila.modelo || '—'}</td>
                      <td>{fila.serial || '—'}</td>
                      <td>{fila.cantidad}</td>
                      <td>S/ {fila.precioCosto.toFixed(2)}</td>
                      <td>
                        {valida ? (
                          <span className={styles.badgeOk}>✓ Válida</span>
                        ) : (
                          <span className={styles.badgeError}>✗ Inválida</span>
                        )}
                      </td>
                      <td>
                        {!valida && (
                          <button
                            className={styles.btnDetalle}
                            onClick={() => setFilaSeleccionada(index)}
                            title="Ver errores"
                          >
                            <AlertTriangle size={16} />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

          {filaSeleccionada !== null && (
            <div className={styles.modalOverlay} onClick={() => setFilaSeleccionada(null)}>
              <div className={styles.modalPanel} onClick={(e) => e.stopPropagation()}>
                <div className={styles.modalHeader}>
                  <h3>Errores en la fila {filaSeleccionada + 1}</h3>
                  <button
                    className={styles.btnCerrar}
                    onClick={() => setFilaSeleccionada(null)}
                  >
                    ✕
                  </button>
                </div>
                <ul className={styles.listaErrores}>
                  {(errores[filaSeleccionada] || []).map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
                <p className={styles.notaEdicion}>
                  Corrige los valores directamente en el archivo Excel y vuelve a subirlo.
                </p>
              </div>
            </div>
          )}

      <section className={styles.historialSection}>
        <h2>Historial de ingresos en almacenes</h2>
        {importaciones.length === 0 ? (
          <div className={styles.vacio}>
            <Clock size={32} />
            <p>No hay importaciones registradas todavía.</p>
          </div>
        ) : (
          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Tracking</th>
                  <th>Almacén</th>
                  <th>Estado</th>
                  <th>Costo total</th>
                  <th>Fecha registro</th>
                  <th>Responsable</th>
                  <th>Archivo</th>
                </tr>
              </thead>
              <tbody>
                {importaciones.map((inc) => (
                  <tr key={inc.id}>
                    <td>{inc.numeroTracking}</td>
                    <td>{inc.almacen}</td>
                    <td>
                      <span
                        className={styles.estadoBadge}
                        style={{ background: `${obtenerColorEstado(inc.estado)}22`, color: obtenerColorEstado(inc.estado) }}
                      >
                        {etiquetaEstado(inc.estado)}
                      </span>
                    </td>
                    <td>S/ {Number(inc.costoTotal || 0).toFixed(2)}</td>
                    <td>{inc.fechaRegistro?.toDate?.()?.toLocaleDateString?.() || inc.fechaRegistro || '—'}</td>
                    <td>{inc.responsable || '—'}</td>
                    <td>{inc.archivoOrigen || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

export default AlmacenesView;

