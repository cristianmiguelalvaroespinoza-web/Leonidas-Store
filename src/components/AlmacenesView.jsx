import React, { useState, useEffect, useCallback } from 'react';
import { db } from '../firebase';
import {
  collection,
  addDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
  doc,
  updateDoc,
  deleteDoc,
} from 'firebase/firestore';
import * as XLSX from 'xlsx-js-style';
import {
  Plus,
  AlertTriangle,
  Clock,
  Download,
  Save,
  Edit,
  Trash2,
  X,
} from 'lucide-react';
import styles from './AlmacenesView.module.css';

const AlmacenesView = ({ usuarioLogueado, tienePermiso }) => {
  const [colaImportacion, setColaImportacion] = useState([]);
  const [vistaPreviaId, setVistaPreviaId] = useState(null);
  const [cargando, setCargando] = useState(false);
  const [importaciones, setImportaciones] = useState([]);
  const [filaSeleccionada, setFilaSeleccionada] = useState(null);
  const [editandoId, setEditandoId] = useState(null);
  const [editData, setEditData] = useState({});
  const [celdaEditando, setCeldaEditando] = useState(null);
  const [valorInput, setValorInput] = useState('');

  const itemActivo = colaImportacion.find((i) => i.id === vistaPreviaId) || null;
  const filas = itemActivo?.filas || [];
  const columnasExcel = itemActivo?.columnasExcel || [];
  const datosCrudos = itemActivo?.datosCrudos || [];
  const errores = itemActivo?.errores || {};
  const nombreArchivo = itemActivo?.nombre || '';
  const archivo = itemActivo?.archivo || null;
  const mostrarVistaPrevia = vistaPreviaId !== null;

  const ALIASES = {
    tracking: ['tracking', 'n° tracking', 'numero tracking', 'número de tracking', 'n tracking', 'ntracking', 'cod tracking', 'cod_tracking'],
    almacen: ['almacén', 'almacen', 'alma', 'n° almacén', 'numero almacen'],
    proveedor: ['proveedor', 'proveedur', 'distribuidor', 'supplier'],
    fechaCompra: ['fecha compra', 'fecha_compra', 'compra', 'fecha de compra', 'fecha', 'orden', 'order'],
    fechaLlegada: ['fecha llegada estimada', 'fecha_estimada_llegada', 'llegada estimada', 'fecha llegada', 'eta'],
    marca: ['marca', 'item'],
    modelo: ['modelo', 'item'],
    serial: ['serial', 's/n', 'n° serie', 'numero de serie', 'serie', 'número de serie'],
    cantidad: ['cantidad', 'cant', 'qty'],
    precioCosto: ['precio costo', 'costo', 'precio_costo', 'costo unitario', 'valor', 'precio'],
    observaciones: ['observaciones', 'observacion', 'notas', 'comentario', 'estatus', 'conformidad'],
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
    // Validación mínima para importación masiva desde Excel
    // Solo validar cantidad y precio; tracking, almacen y fecha son opcionales
    if (isNaN(fila.cantidad) || fila.cantidad <= 0) errs.push('Cantidad inválida');
    if (isNaN(fila.precioCosto) || fila.precioCosto < 0) errs.push('Precio costo inválido');
    return errs;
  };

  useEffect(() => {
    const q = query(
      collection(db, 'ingresos_almacen'),
      orderBy('fechaRegistro', 'asc')
    );
    const unsub = onSnapshot(q, (snap) => {
      setImportaciones(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    return () => unsub();
  }, []);

  // Función para convertir número serial de Excel a fecha legible
  const excelSerialToDate = (serial) => {
    if (!serial && serial !== 0) return '';
    // Excel serial date: días desde 1900-01-01
    const excelEpoch = new Date(1899, 11, 30); // 1899-12-30
    const date = new Date(excelEpoch.getTime() + serial * 24 * 60 * 60 * 1000);
    return date.toLocaleDateString('es-PE', { year: 'numeric', month: '2-digit', day: '2-digit' });
  };

  const manejarArchivo = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const extensionesValidas = ['xlsx', 'xls', 'csv'];
    const archivosValidos = [];
    for (const file of files) {
      const ext = file.name.split('.').pop()?.toLowerCase();
      if (!extensionesValidas.includes(ext)) {
        alert(`❌ Formato no válido en "${file.name}". Usa .xlsx, .xls o .csv`);
        continue;
      }
      archivosValidos.push(file);
    }
    if (archivosValidos.length === 0) return;

    const nuevosItems = [];
    for (const file of archivosValidos) {
      const buffer = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (evt) => resolve(evt.target.result);
        reader.onerror = () => reject(new Error('Error leyendo archivo'));
        reader.readAsArrayBuffer(file);
      });

      try {
        const libro = XLSX.read(buffer, { type: 'array' });
        const hoja = libro.Sheets[libro.SheetNames[0]];
        // Leer desde la fila 4 (índice 3) donde están los encabezados reales (N°, FECHA, ORDER, etc.)
        const datosCrudos = XLSX.utils.sheet_to_json(hoja, { range: 3, defval: '' });

        // Obtener encabezados reales desde los datos, filtrando columnas __EMPTY
        const encabezadosCompletos = datosCrudos.length > 0 ? Object.keys(datosCrudos[0]) : [];
        const encabezados = encabezadosCompletos.filter(col => !col.toString().startsWith('__EMPTY') && col.trim() !== '');

        // Filtrar datos crudos para eliminar columnas __EMPTY
        const datosCrudosFiltrados = datosCrudos.map(fila => {
          const filaFiltrada = {};
          encabezadosCompletos.forEach(col => {
            if (!col.toString().startsWith('__EMPTY') && col.trim() !== '') {
              filaFiltrada[col] = fila[col];
            }
          });
          return filaFiltrada;
        });

        const normalizadas = datosCrudosFiltrados.map(normalizarFila);
        const erroresNuevos = {};
        normalizadas.forEach((f, i) => {
          const e = validarFila(f, i);
          if (e.length > 0) erroresNuevos[i] = e;
        });

        const id = Date.now() + Math.random().toString(36).slice(2, 9);
        nuevosItems.push({
          id,
          nombre: file.name,
          archivo: file,
          filas: normalizadas,
          columnasExcel: encabezados,
          datosCrudos: datosCrudosFiltrados,
          errores: erroresNuevos,
        });
      } catch (error) {
        console.error('Error al leer Excel:', error);
        alert(`❌ No se pudo leer el archivo "${file.name}".`);
      }
    }

    if (nuevosItems.length > 0) {
      setColaImportacion((prev) => [...prev, ...nuevosItems]);
      // Mostrar vista previa del primero agregado si no hay ninguna activa
      if (vistaPreviaId === null) {
        setVistaPreviaId(nuevosItems[0].id);
      }
    }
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
    if (colaImportacion.length === 0) {
      alert('⚠️ No hay archivos en la cola de importación.');
      return;
    }

    let totalFilasValidas = 0;
    colaImportacion.forEach((item) => {
      totalFilasValidas += item.filas.filter((_, i) => !item.errores[i]).length;
    });

    if (totalFilasValidas === 0) {
      alert('⚠️ No hay filas válidas para importar. Corrige los errores marcados.');
      return;
    }

    setCargando(true);
    try {
      let importados = 0;
      const resumenPorArchivo = [];
      for (const item of colaImportacion) {
        const filasValidas = item.filas.filter((_, i) => !item.errores[i]);
        let indexGlobal = 0;
        let importadosArchivo = 0;
        const loteImportacion = item.id; // Identificador único por archivo importado
        for (const fila of filasValidas) {
          const costoTotal = fila.cantidad * fila.precioCosto;
          const datosOriginales = item.datosCrudos[indexGlobal] || {};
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
            archivoOrigen: item.nombre,
            loteImportacion, // Agrupa las filas de un mismo archivo Excel
            observaciones: fila.observaciones,
            ...datosOriginales,
            columnasExcel: item.columnasExcel,
          });
          importados++;
          importadosArchivo++;
          indexGlobal++;
        }
        resumenPorArchivo.push({ nombre: item.nombre, cantidad: importadosArchivo });
      }
      const mensajeResumen = resumenPorArchivo
        .map((r) => `• ${r.nombre}: ${r.cantidad} ingreso(s)`)
        .join('\n');
      alert(`✅ Importación completada.\n\n${mensajeResumen}\n\nTotal: ${importados} ingreso(s).`);
      setColaImportacion([]);
      setVistaPreviaId(null);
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

  const handleEditClick = (inc) => {
    setEditandoId(inc.id);
    // Cargar todos los campos del Excel original si existen, además de los básicos
    // Los nombres de clave coinciden con los encabezados del Excel (ej: "N°", "FECHA", "ORDER", etc.)
    setEditData({
      numeroTracking: inc.numeroTracking || '',
      almacen: inc.almacen || '',
      estado: inc.estado || 'PENDIENTE',
      costoTotal: inc.costoTotal || 0,
      observaciones: inc.observaciones || '',
      // Campos originales del Excel para poder editarlos y guardarlos
      // Usamos los nombres exactos de las columnas del Excel
      nro: inc['N°'] || inc.nro || '',
      fecha: inc['FECHA'] || inc.fecha || '',
      order: inc['ORDER'] || inc.order || '',
      numeroSerie: inc['NÚMERO DE SERIE'] || inc.numeroSerie || '',
      item: inc['ITEM'] || inc.item || '',
      cantidad: inc['CANTIDAD'] !== undefined ? inc['CANTIDAD'] : (inc.cantidad || 1),
      valor: inc['VALOR'] !== undefined ? inc['VALOR'] : (inc.valor || 0),
      tracking: inc['TRACKING'] || inc.tracking || '',
      estatus: inc['ESTATUS'] || inc.estatus || '',
      conformidad: inc['CONFORMIDAD'] || inc.conformidad || '',
    });
  };

  const handleCancelEdit = () => {
    setEditandoId(null);
    setEditData({});
  };

  const guardarEdicionCelda = async () => {
    if (!celdaEditando) return;
    try {
      await updateDoc(doc(db, 'ingresos_almacen', celdaEditando.id), {
        [celdaEditando.campoFirestore]: valorInput,
      });
      setCeldaEditando(null);
      setValorInput('');
    } catch (error) {
      console.error('Error al editar celda:', error);
      alert('❌ No se pudo actualizar la celda: ' + error.message);
    }
  };

  const handleSaveEdit = async () => {
    if (!editandoId) return;
    if (!window.confirm('¿Guardar los cambios realizados en este ingreso?')) return;
    try {
      const data = {
        numeroTracking: editData.numeroTracking,
        almacen: editData.almacen,
        estado: editData.estado,
        costoTotal: Number(editData.costoTotal) || 0,
        observaciones: editData.observaciones,
      };
      // Buscar el ingreso actual para conservar los datos originales del Excel si existen
      const incActual = importaciones.find((i) => i.id === editandoId);
      if (incActual) {
        // Conservar columnasExcel si ya existe
        if (incActual.columnasExcel) {
          data.columnasExcel = incActual.columnasExcel;
        }
        // Guardar campos originales del Excel con los nombres exactos de columna del Excel
        if (editData.nro && editData.nro !== '') data['N°'] = editData.nro;
        if (editData.fecha && editData.fecha !== '') data['FECHA'] = editData.fecha;
        if (editData.order && editData.order !== '') data['ORDER'] = editData.order;
        if (editData.numeroSerie && editData.numeroSerie !== '') data['NÚMERO DE SERIE'] = editData.numeroSerie;
        if (editData.item && editData.item !== '') data['ITEM'] = editData.item;
        if (editData.cantidad !== undefined && editData.cantidad !== '') data['CANTIDAD'] = Number(editData.cantidad) || 1;
        if (editData.valor !== undefined && editData.valor !== '') data['VALOR'] = Number(editData.valor) || 0;
        if (editData.tracking && editData.tracking !== '') data['TRACKING'] = editData.tracking;
        if (editData.estatus && editData.estatus !== '') data['ESTATUS'] = editData.estatus;
        if (editData.conformidad && editData.conformidad !== '') data['CONFORMIDAD'] = editData.conformidad;
      }
      await updateDoc(doc(db, 'ingresos_almacen', editandoId), data);
      alert('✅ Ingreso actualizado correctamente.');
      setEditandoId(null);
      setEditData({});
    } catch (error) {
      console.error('Error al editar ingreso:', error);
      alert('❌ No se pudo actualizar el ingreso: ' + error.message);
    }
  };

  const editarImportacion = async (id, data) => {
    try {
      await updateDoc(doc(db, 'ingresos_almacen', id), data);
      alert('✅ Ingreso actualizado correctamente.');
    } catch (error) {
      console.error('Error al editar ingreso:', error);
      alert('❌ No se pudo actualizar el ingreso: ' + error.message);
    }
  };

  const eliminarTodasImportaciones = async () => {
    if (importaciones.length === 0) {
      alert('⚠️ No hay registros para eliminar.');
      return;
    }
    if (!window.confirm(`¿Eliminar TODOS los ${importaciones.length} ingresos de almacenes? Esta acción no se puede deshacer.`)) return;
    try {
      const q = query(collection(db, 'ingresos_almacen'));
      const { getDocs } = await import('firebase/firestore');
      const snap = await getDocs(q);
      const batchPromises = snap.docs.map((d) => deleteDoc(doc(db, 'ingresos_almacen', d.id)));
      await Promise.all(batchPromises);
      alert(`✅ Se eliminaron ${snap.docs.length} ingreso(s) correctamente.`);
    } catch (error) {
      console.error('Error al eliminar todos:', error);
      alert('❌ No se pudieron eliminar los registros: ' + error.message);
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
            <span>Haz clic para seleccionar archivo(s)</span>
            <span className={styles.hint}> (.xlsx · .xls · .csv)</span>
          </p>
          <input
            id="input-excel"
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            onChange={manejarArchivo}
            style={{ display: 'none' }}
          />
        </div>

        {colaImportacion.length > 0 && (
          <div className={styles.colaImportacion}>
            <strong>Cola de importación:</strong>
            <ul className={styles.listaCola}>
              {colaImportacion.map((item) => (
                <li key={item.id} className={styles.itemCola}>
                  <span
                    onClick={() => setVistaPreviaId(item.id)}
                    className={`${styles.nombreCola} ${vistaPreviaId === item.id ? styles.activo : ''}`}
                  >
                    📄 {item.nombre} ({item.filas.length} fila(s))
                  </span>
                  <button
                    className={styles.btnCancel}
                    onClick={(e) => {
                      e.stopPropagation();
                      const siguiente = colaImportacion.filter((i) => i.id !== item.id);
                      setColaImportacion(siguiente);
                      if (vistaPreviaId === item.id) {
                        setVistaPreviaId(siguiente.length > 0 ? siguiente[0].id : null);
                      }
                    }}
                  >
                    Quitar
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {itemActivo && itemActivo.filas.length > 0 && (
        <section className={styles.previewSection}>
          <div className={styles.previewHeader}>
            <h2>Vista previa ({filas.length} fila(s) × {columnasExcel.length} columna(s))</h2>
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
                  <Save size={18} /> Importar Almacén
                </>
              )}
            </button>
          </div>

          <div className={styles.tableWrapper}>
            <div className={styles.excelHeader}>
              <strong>ALMACÉN 1: INFORME DE COMPRAS JULIO 2026</strong>
            </div>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>#</th>
                  {columnasExcel.map((col, idx) => (
                    <th key={idx}>{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {datosCrudos.map((fila, index) => {
                  const filaErrores = errores[index] || [];
                  const valida = filaErrores.length === 0;
                  return (
                    <tr
                      key={index}
                      className={`${styles.fila} ${!valida ? styles.filaInvalida : ''}`}
                    >
                      <td>{index + 1}</td>
                      {columnasExcel.map((col, idx) => {
                        let valor = fila[col];
                        // Convertir números seriales de Excel a fechas legibles para columnas de fecha
                        if (
                          (col.toLowerCase().includes('fecha') || col.toLowerCase().includes('llegada')) &&
                          !isNaN(Number(valor)) &&
                          valor !== ''
                        ) {
                          valor = excelSerialToDate(Number(valor));
                        }
                        return (
                          <td
                            key={idx}
                            className={valida ? styles.celdaOk : styles.celdaError}
                          >
                            {valor === undefined || valor === null || valor === '' ? '—' : valor}
                          </td>
                        );
                      })}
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
        <div className={styles.historialHeader}>
          <h2>Historial de ingresos en almacenes</h2>
          <div className={styles.historialActions}>
            {importaciones.length > 0 && (
              <>
                <button
                  className={`${styles.btn} ${styles.btnEditar}`}
                  onClick={eliminarTodasImportaciones}
                  title="Eliminar todo el historial"
                >
                  <Trash2 size={16} /> Eliminar todo
                </button>
              </>
            )}
          </div>
        </div>
        {importaciones.length === 0 ? (
          <div className={styles.vacio}>
            <Clock size={32} />
            <p>No hay importaciones registradas todavía.</p>
          </div>
        ) : (
          <>
            <div className={styles.tableWrapper}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th className={styles.colNro}>N°</th>
                    <th className={styles.colFecha}>FECHA</th>
                    <th className={styles.colOrder}>ORDER</th>
                    <th className={styles.colSerie}>NÚMERO DE SERIE</th>
                    <th className={styles.colItem}>ITEM</th>
                    <th className={styles.colCantidad}>CANTIDAD</th>
                    <th className={styles.colValor}>VALOR</th>
                    <th className={styles.colTracking}>TRACKING</th>
                    <th className={styles.colEstatus}>ESTATUS</th>
                    <th className={styles.colConformidad}>CONFORMIDAD</th>
                    <th>Almacén</th>
                    <th>Costo total</th>
                  </tr>
                </thead>
                <tbody>
                  {importaciones.map((inc) => (
                    <tr key={inc.id}>
                      <td
                        className={styles.colNro}
                        onClick={() => {
                          setCeldaEditando({ id: inc.id, campo: 'N°', campoFirestore: 'N°' });
                          setValorInput(String(inc['N°'] || inc.nro || ''));
                        }}
                      >
                        {celdaEditando?.id === inc.id && celdaEditando?.campo === 'N°' ? (
                          <input
                            style={{ width: '100%', padding: '4px', boxSizing: 'border-box', fontSize: '14px' }}
                            value={valorInput}
                            onChange={(e) => setValorInput(e.target.value)}
                            onBlur={guardarEdicionCelda}
                            onKeyDown={(e) => e.key === 'Enter' && guardarEdicionCelda()}
                            autoFocus
                          />
                        ) : (
                          inc['N°'] || inc.nro || '—'
                        )}
                      </td>
                      <td
                        className={styles.colFecha}
                        onClick={() => {
                          setCeldaEditando({ id: inc.id, campo: 'FECHA', campoFirestore: 'FECHA' });
                          setValorInput(String(inc['FECHA'] || inc.fecha || ''));
                        }}
                      >
                        {celdaEditando?.id === inc.id && celdaEditando?.campo === 'FECHA' ? (
                          <input
                            style={{ width: '100%', padding: '4px', boxSizing: 'border-box', fontSize: '14px' }}
                            value={valorInput}
                            onChange={(e) => setValorInput(e.target.value)}
                            onBlur={guardarEdicionCelda}
                            onKeyDown={(e) => e.key === 'Enter' && guardarEdicionCelda()}
                            autoFocus
                          />
                        ) : (
                          inc['FECHA'] || inc.fecha || '—'
                        )}
                      </td>
                      <td
                        className={styles.colOrder}
                        onClick={() => {
                          setCeldaEditando({ id: inc.id, campo: 'ORDER', campoFirestore: 'ORDER' });
                          setValorInput(String(inc['ORDER'] || inc.order || ''));
                        }}
                      >
                        {celdaEditando?.id === inc.id && celdaEditando?.campo === 'ORDER' ? (
                          <input
                            style={{ width: '100%', padding: '4px', boxSizing: 'border-box', fontSize: '14px' }}
                            value={valorInput}
                            onChange={(e) => setValorInput(e.target.value)}
                            onBlur={guardarEdicionCelda}
                            onKeyDown={(e) => e.key === 'Enter' && guardarEdicionCelda()}
                            autoFocus
                          />
                        ) : (
                          inc['ORDER'] || inc.order || '—'
                        )}
                      </td>
                      <td
                        className={styles.colSerie}
                        onClick={() => {
                          setCeldaEditando({
                            id: inc.id,
                            campo: 'NÚMERO DE SERIE',
                            campoFirestore: 'NÚMERO DE SERIE',
                          });
                          setValorInput(String(inc['NÚMERO DE SERIE'] || inc.numeroSerie || ''));
                        }}
                      >
                        {celdaEditando?.id === inc.id && celdaEditando?.campo === 'NÚMERO DE SERIE' ? (
                          <input
                            style={{ width: '100%', padding: '4px', boxSizing: 'border-box', fontSize: '14px' }}
                            value={valorInput}
                            onChange={(e) => setValorInput(e.target.value)}
                            onBlur={guardarEdicionCelda}
                            onKeyDown={(e) => e.key === 'Enter' && guardarEdicionCelda()}
                            autoFocus
                          />
                        ) : (
                          inc['NÚMERO DE SERIE'] || inc.numeroSerie || '—'
                        )}
                      </td>
                      <td
                        className={styles.colItem}
                        onClick={() => {
                          setCeldaEditando({ id: inc.id, campo: 'ITEM', campoFirestore: 'ITEM' });
                          setValorInput(String(inc['ITEM'] || inc.item || ''));
                        }}
                      >
                        {celdaEditando?.id === inc.id && celdaEditando?.campo === 'ITEM' ? (
                          <input
                            style={{ width: '100%', padding: '4px', boxSizing: 'border-box', fontSize: '14px' }}
                            value={valorInput}
                            onChange={(e) => setValorInput(e.target.value)}
                            onBlur={guardarEdicionCelda}
                            onKeyDown={(e) => e.key === 'Enter' && guardarEdicionCelda()}
                            autoFocus
                          />
                        ) : (
                          inc['ITEM'] || inc.item || '—'
                        )}
                      </td>
                      <td
                        className={styles.colCantidad}
                        onClick={() => {
                          setCeldaEditando({
                            id: inc.id,
                            campo: 'CANTIDAD',
                            campoFirestore: 'CANTIDAD',
                          });
                          setValorInput(
                            String(
                              inc['CANTIDAD'] !== undefined
                                ? inc['CANTIDAD']
                                : inc.cantidad !== undefined
                                ? inc.cantidad
                                : ''
                            )
                          );
                        }}
                      >
                        {celdaEditando?.id === inc.id && celdaEditando?.campo === 'CANTIDAD' ? (
                          <input
                            style={{ width: '100%', padding: '4px', boxSizing: 'border-box', fontSize: '14px' }}
                            value={valorInput}
                            onChange={(e) => setValorInput(e.target.value)}
                            onBlur={guardarEdicionCelda}
                            onKeyDown={(e) => e.key === 'Enter' && guardarEdicionCelda()}
                            autoFocus
                          />
                        ) : (
                          inc['CANTIDAD'] !== undefined
                            ? inc['CANTIDAD']
                            : inc.cantidad !== undefined
                            ? inc.cantidad
                            : '—'
                        )}
                      </td>
                      <td
                        className={styles.colValor}
                        onClick={() => {
                          setCeldaEditando({ id: inc.id, campo: 'VALOR', campoFirestore: 'VALOR' });
                          setValorInput(
                            String(
                              inc['VALOR'] !== undefined
                                ? inc['VALOR']
                                : inc.valor !== undefined
                                ? inc.valor
                                : ''
                            )
                          );
                        }}
                      >
                        {celdaEditando?.id === inc.id && celdaEditando?.campo === 'VALOR' ? (
                          <input
                            style={{ width: '100%', padding: '4px', boxSizing: 'border-box', fontSize: '14px' }}
                            value={valorInput}
                            onChange={(e) => setValorInput(e.target.value)}
                            onBlur={guardarEdicionCelda}
                            onKeyDown={(e) => e.key === 'Enter' && guardarEdicionCelda()}
                            autoFocus
                          />
                        ) : (
                          inc['VALOR'] !== undefined
                            ? inc['VALOR']
                            : inc.valor !== undefined
                            ? inc.valor
                            : '—'
                        )}
                      </td>
                      <td
                        className={styles.colTracking}
                        onClick={() => {
                          setCeldaEditando({
                            id: inc.id,
                            campo: 'TRACKING',
                            campoFirestore: 'TRACKING',
                          });
                          setValorInput(String(inc['TRACKING'] || inc.tracking || ''));
                        }}
                      >
                        {celdaEditando?.id === inc.id && celdaEditando?.campo === 'TRACKING' ? (
                          <input
                            style={{ width: '100%', padding: '4px', boxSizing: 'border-box', fontSize: '14px' }}
                            value={valorInput}
                            onChange={(e) => setValorInput(e.target.value)}
                            onBlur={guardarEdicionCelda}
                            onKeyDown={(e) => e.key === 'Enter' && guardarEdicionCelda()}
                            autoFocus
                          />
                        ) : (
                          inc['TRACKING'] || inc.tracking || '—'
                        )}
                      </td>
                      <td
                        className={styles.colEstatus}
                        onClick={() => {
                          setCeldaEditando({
                            id: inc.id,
                            campo: 'ESTATUS',
                            campoFirestore: 'ESTATUS',
                          });
                          setValorInput(String(inc['ESTATUS'] || inc.estatus || ''));
                        }}
                      >
                        {celdaEditando?.id === inc.id && celdaEditando?.campo === 'ESTATUS' ? (
                          <input
                            style={{ width: '100%', padding: '4px', boxSizing: 'border-box', fontSize: '14px' }}
                            value={valorInput}
                            onChange={(e) => setValorInput(e.target.value)}
                            onBlur={guardarEdicionCelda}
                            onKeyDown={(e) => e.key === 'Enter' && guardarEdicionCelda()}
                            autoFocus
                          />
                        ) : (
                          inc['ESTATUS'] || inc.estatus || '—'
                        )}
                      </td>
                      <td
                        className={styles.colConformidad}
                        onClick={() => {
                          setCeldaEditando({
                            id: inc.id,
                            campo: 'CONFORMIDAD',
                            campoFirestore: 'CONFORMIDAD',
                          });
                          setValorInput(String(inc['CONFORMIDAD'] || inc.conformidad || ''));
                        }}
                      >
                        {celdaEditando?.id === inc.id && celdaEditando?.campo === 'CONFORMIDAD' ? (
                          <input
                            style={{ width: '100%', padding: '4px', boxSizing: 'border-box', fontSize: '14px' }}
                            value={valorInput}
                            onChange={(e) => setValorInput(e.target.value)}
                            onBlur={guardarEdicionCelda}
                            onKeyDown={(e) => e.key === 'Enter' && guardarEdicionCelda()}
                            autoFocus
                          />
                        ) : (
                          inc['CONFORMIDAD'] || inc.conformidad || '—'
                        )}
                      </td>
                      <td
                        onClick={() => {
                          setCeldaEditando({
                            id: inc.id,
                            campo: 'almacen',
                            campoFirestore: 'almacen',
                          });
                          setValorInput(String(inc.almacen || ''));
                        }}
                      >
                        {celdaEditando?.id === inc.id && celdaEditando?.campo === 'almacen' ? (
                          <input
                            style={{ width: '100%', padding: '4px', boxSizing: 'border-box', fontSize: '14px' }}
                            value={valorInput}
                            onChange={(e) => setValorInput(e.target.value)}
                            onBlur={guardarEdicionCelda}
                            onKeyDown={(e) => e.key === 'Enter' && guardarEdicionCelda()}
                            autoFocus
                          />
                        ) : (
                          inc.almacen
                        )}
                      </td>
                      <td
                        onClick={() => {
                          setCeldaEditando({
                            id: inc.id,
                            campo: 'costoTotal',
                            campoFirestore: 'costoTotal',
                          });
                          setValorInput(String(inc.costoTotal || 0));
                        }}
                      >
                        {celdaEditando?.id === inc.id && celdaEditando?.campo === 'costoTotal' ? (
                          <input
                            style={{ width: '100%', padding: '4px', boxSizing: 'border-box', fontSize: '14px' }}
                            value={valorInput}
                            onChange={(e) => setValorInput(e.target.value)}
                            onBlur={guardarEdicionCelda}
                            onKeyDown={(e) => e.key === 'Enter' && guardarEdicionCelda()}
                            autoFocus
                          />
                        ) : (
                          `S/ ${Number(inc.costoTotal || 0).toFixed(2)}`
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {editandoId !== null && (
              <div className={styles.editForm}>
                <h3>Editar ingreso</h3>
                <div className={styles.editFormGrid}>
                  <div className={styles.editField}>
                    <label>Tracking</label>
                    <input
                      type="text"
                      value={editData.numeroTracking}
                      onChange={(e) => setEditData({ ...editData, numeroTracking: e.target.value })}
                    />
                  </div>
                  <div className={styles.editField}>
                    <label>Almacén</label>
                    <input
                      type="text"
                      value={editData.almacen}
                      onChange={(e) => setEditData({ ...editData, almacen: e.target.value })}
                    />
                  </div>
                  <div className={styles.editField}>
                    <label>Estado</label>
                    <select
                      value={editData.estado}
                      onChange={(e) => setEditData({ ...editData, estado: e.target.value })}
                    >
                      <option value="PENDIENTE">Pendiente</option>
                      <option value="EN_TRANSITO">En tránsito</option>
                      <option value="LLEGADO">Llegado</option>
                      <option value="CANCELADO">Cancelado</option>
                    </select>
                  </div>
                  <div className={styles.editField}>
                    <label>Costo total (S/)</label>
                    <input
                      type="number"
                      value={editData.costoTotal}
                      onChange={(e) => setEditData({ ...editData, costoTotal: e.target.value })}
                    />
                  </div>
                  <div className={styles.editField}>
                    <label>Observaciones</label>
                    <input
                      type="text"
                      value={editData.observaciones}
                      onChange={(e) => setEditData({ ...editData, observaciones: e.target.value })}
                    />
                  </div>
                  <div className={styles.editField}>
                    <label>N°</label>
                    <input
                      type="text"
                      value={editData.nro}
                      onChange={(e) => setEditData({ ...editData, nro: e.target.value })}
                    />
                  </div>
                  <div className={styles.editField}>
                    <label>Fecha</label>
                    <input
                      type="text"
                      value={editData.fecha}
                      onChange={(e) => setEditData({ ...editData, fecha: e.target.value })}
                    />
                  </div>
                  <div className={styles.editField}>
                    <label>Order</label>
                    <input
                      type="text"
                      value={editData.order}
                      onChange={(e) => setEditData({ ...editData, order: e.target.value })}
                    />
                  </div>
                  <div className={styles.editField}>
                    <label>Número de Serie</label>
                    <input
                      type="text"
                      value={editData.numeroSerie}
                      onChange={(e) => setEditData({ ...editData, numeroSerie: e.target.value })}
                    />
                  </div>
                  <div className={styles.editField}>
                    <label>Item</label>
                    <input
                      type="text"
                      value={editData.item}
                      onChange={(e) => setEditData({ ...editData, item: e.target.value })}
                    />
                  </div>
                  <div className={styles.editField}>
                    <label>Cantidad</label>
                    <input
                      type="number"
                      value={editData.cantidad}
                      onChange={(e) => setEditData({ ...editData, cantidad: e.target.value })}
                    />
                  </div>
                  <div className={styles.editField}>
                    <label>Valor</label>
                    <input
                      type="number"
                      value={editData.valor}
                      onChange={(e) => setEditData({ ...editData, valor: e.target.value })}
                    />
                  </div>
                  <div className={styles.editField}>
                    <label>Tracking</label>
                    <input
                      type="text"
                      value={editData.tracking}
                      onChange={(e) => setEditData({ ...editData, tracking: e.target.value })}
                    />
                  </div>
                  <div className={styles.editField}>
                    <label>Estatus</label>
                    <input
                      type="text"
                      value={editData.estatus}
                      onChange={(e) => setEditData({ ...editData, estatus: e.target.value })}
                    />
                  </div>
                  <div className={styles.editField}>
                    <label>Conformidad</label>
                    <input
                      type="text"
                      value={editData.conformidad}
                      onChange={(e) => setEditData({ ...editData, conformidad: e.target.value })}
                    />
                  </div>
                </div>
                <div className={styles.editFormActions}>
                  <button className={styles.btnSaveEdit} onClick={handleSaveEdit}>
                    <Save size={16} /> Guardar cambios
                  </button>
                  <button className={styles.btnCancelEdit} onClick={handleCancelEdit}>
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
};

export default AlmacenesView;

