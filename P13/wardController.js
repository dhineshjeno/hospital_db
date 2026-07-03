const wardRepository = require('../repositories/wardRepository');
const patientRepository = require('../repositories/patientRepository');
const doctorRepository = require('../repositories/doctorRepository');
const {
  validateCreateWard, validateUpdateWard,
  validateCreateBed, validateUpdateBedStatus,
  validateCreateAdmission, validateTransfer, validateDischarge,
} = require('../validators/wardValidator');
const { ApiError } = require('../utils/ApiError');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function assertValidId(id, label) {
  if (!UUID_REGEX.test(id)) throw ApiError.badRequest(`${label} must be a valid UUID.`);
}
function parsePagination(q, defaultSize = 20) {
  return {
    page: Math.max(1, parseInt(q.page, 10) || 1),
    pageSize: Math.min(100, Math.max(1, parseInt(q.pageSize, 10) || defaultSize)),
  };
}

// ─── Wards ────────────────────────────────────────────────────────────────────

async function createWard(req, res, next) {
  try {
    validateCreateWard(req.body);
    const ward = await wardRepository.createWard(req.body);
    res.status(201).json({ status: 'ok', data: ward });
  } catch (error) {
    if (error.code === '23505') return next(ApiError.conflict('A ward with this ward_code already exists.'));
    return next(error);
  }
}

async function listWards(req, res, next) {
  try {
    let isActive;
    if (req.query.isActive === 'true') isActive = true;
    if (req.query.isActive === 'false') isActive = false;
    const wards = await wardRepository.listWards({
      wardType: req.query.wardType || null,
      isActive,
    });
    res.json({ status: 'ok', data: wards });
  } catch (error) { next(error); }
}

async function getWardById(req, res, next) {
  try {
    assertValidId(req.params.id, 'ward_id');
    const ward = await wardRepository.findWardById(req.params.id);
    if (!ward) throw ApiError.notFound('Ward not found.');
    res.json({ status: 'ok', data: ward });
  } catch (error) { next(error); }
}

async function updateWard(req, res, next) {
  try {
    assertValidId(req.params.id, 'ward_id');
    validateUpdateWard(req.body);
    const existing = await wardRepository.findWardById(req.params.id);
    if (!existing) throw ApiError.notFound('Ward not found.');
    const ward = await wardRepository.updateWard(req.params.id, req.body);
    res.json({ status: 'ok', data: ward });
  } catch (error) { next(error); }
}

// ─── Beds ─────────────────────────────────────────────────────────────────────

async function createBed(req, res, next) {
  try {
    assertValidId(req.params.wardId, 'ward_id');
    validateCreateBed(req.body);
    const ward = await wardRepository.findWardById(req.params.wardId);
    if (!ward) throw ApiError.notFound('Ward not found.');
    const bed = await wardRepository.createBed(req.params.wardId, req.body);
    res.status(201).json({ status: 'ok', data: bed });
  } catch (error) {
    if (error.code === '23505') return next(ApiError.conflict('A bed with this number already exists in this ward.'));
    return next(error);
  }
}

async function listBeds(req, res, next) {
  try {
    assertValidId(req.params.wardId, 'ward_id');
    const ward = await wardRepository.findWardById(req.params.wardId);
    if (!ward) throw ApiError.notFound('Ward not found.');
    const beds = await wardRepository.listBeds(req.params.wardId, req.query.status || null);
    res.json({ status: 'ok', data: beds });
  } catch (error) { next(error); }
}

async function updateBedStatus(req, res, next) {
  try {
    assertValidId(req.params.wardId, 'ward_id');
    assertValidId(req.params.bedId, 'bed_id');
    validateUpdateBedStatus(req.body);
    const bed = await wardRepository.findBedById(req.params.bedId, req.params.wardId);
    if (!bed) throw ApiError.notFound('Bed not found in this ward.');
    if (bed.status === 'occupied' && req.body.status !== 'occupied') {
      throw ApiError.conflict('Cannot manually change status of an occupied bed. Use the discharge process.');
    }
    const updated = await wardRepository.updateBedStatus(req.params.bedId, req.body.status);
    res.json({ status: 'ok', data: updated });
  } catch (error) { next(error); }
}

// ─── Admissions ───────────────────────────────────────────────────────────────

async function createAdmission(req, res, next) {
  try {
    validateCreateAdmission(req.body);

    const [patient, doctor, bed] = await Promise.all([
      patientRepository.findPatientById(req.body.patient_id),
      doctorRepository.findDoctorById(req.body.admitting_doctor_id),
      wardRepository.findBedByIdOnly(req.body.bed_id),
    ]);
    if (!patient) throw ApiError.notFound('Patient not found.');
    if (!doctor) throw ApiError.notFound('Admitting doctor not found.');
    if (!bed) throw ApiError.notFound('Bed not found.');
    if (bed.ward_id !== req.body.ward_id) {
      throw ApiError.badRequest('bed_id does not belong to the specified ward_id.');
    }

    const admission = await wardRepository.createAdmission(req.body);
    res.status(201).json({ status: 'ok', data: admission });
  } catch (error) {
    if (error.code === 'BED_NOT_FOUND') return next(ApiError.notFound('Bed not found.'));
    if (error.code === 'BED_UNAVAILABLE') return next(ApiError.conflict(error.message));
    if (error.code === '23505' && error.constraint === 'uq_admissions_one_active_patient') {
      return next(ApiError.conflict('This patient already has an active admission.'));
    }
    if (error.code === '23505' && error.constraint === 'uq_admissions_one_active_bed') {
      return next(ApiError.conflict('This bed is already occupied by another active admission.'));
    }
    return next(error);
  }
}

async function listAdmissions(req, res, next) {
  try {
    const { page, pageSize } = parsePagination(req.query);
    const { rows, totalCount } = await wardRepository.listAdmissions({
      patientId: req.query.patientId || null,
      wardId: req.query.wardId || null,
      status: req.query.status || null,
      page, pageSize,
    });
    res.json({
      status: 'ok', data: rows,
      pagination: { page, pageSize, totalCount, totalPages: Math.ceil(totalCount / pageSize) || 1 },
    });
  } catch (error) { next(error); }
}

async function getAdmissionById(req, res, next) {
  try {
    assertValidId(req.params.id, 'admission_id');
    const admission = await wardRepository.findAdmissionById(req.params.id);
    if (!admission) throw ApiError.notFound('Admission not found.');
    res.json({ status: 'ok', data: admission });
  } catch (error) { next(error); }
}

// ─── Transfer ─────────────────────────────────────────────────────────────────

async function transferPatient(req, res, next) {
  try {
    assertValidId(req.params.id, 'admission_id');
    validateTransfer(req.body);
    const transfer = await wardRepository.transferPatient(req.params.id, req.body);
    res.status(201).json({ status: 'ok', data: transfer });
  } catch (error) {
    if (error.code === 'ADM_NOT_FOUND') return next(ApiError.notFound('Admission not found.'));
    if (error.code === 'ADM_NOT_ACTIVE') return next(ApiError.conflict(error.message));
    if (error.code === 'SAME_BED') return next(ApiError.conflict(error.message));
    if (error.code === 'BED_NOT_FOUND') return next(ApiError.notFound('Target bed not found.'));
    if (error.code === 'BED_UNAVAILABLE') return next(ApiError.conflict(error.message));
    if (error.code === 'BED_WARD_MISMATCH') return next(ApiError.badRequest(error.message));
    return next(error);
  }
}

// ─── Discharge ────────────────────────────────────────────────────────────────

async function dischargePatient(req, res, next) {
  try {
    assertValidId(req.params.id, 'admission_id');
    validateDischarge(req.body);
    const doctor = await doctorRepository.findDoctorById(req.body.discharged_by_doctor_id);
    if (!doctor) throw ApiError.notFound('Discharging doctor not found.');
    const discharge = await wardRepository.dischargePatient(req.params.id, req.body);
    res.status(201).json({ status: 'ok', data: discharge });
  } catch (error) {
    if (error.code === 'ADM_NOT_FOUND') return next(ApiError.notFound('Admission not found.'));
    if (error.code === 'ADM_NOT_ACTIVE') return next(ApiError.conflict(error.message));
    if (error.code === '23505') return next(ApiError.conflict('This admission already has a discharge record.'));
    return next(error);
  }
}

// ─── Ward occupancy report ────────────────────────────────────────────────────

async function getOccupancyReport(req, res, next) {
  try {
    const report = await wardRepository.getWardOccupancyReport();
    const totals = report.reduce((acc, w) => ({
      total_wards: acc.total_wards + 1,
      total_beds: acc.total_beds + w.total_beds,
      available_beds: acc.available_beds + w.available_beds,
      occupied_beds: acc.occupied_beds + w.occupied_beds,
    }), { total_wards: 0, total_beds: 0, available_beds: 0, occupied_beds: 0 });

    res.json({
      status: 'ok',
      data: {
        summary: {
          ...totals,
          overall_occupancy_pct: totals.total_beds > 0
            ? parseFloat((totals.occupied_beds / totals.total_beds * 100).toFixed(1))
            : 0,
        },
        wards: report,
      },
    });
  } catch (error) { next(error); }
}

module.exports = {
  createWard, listWards, getWardById, updateWard,
  createBed, listBeds, updateBedStatus,
  createAdmission, listAdmissions, getAdmissionById,
  transferPatient, dischargePatient,
  getOccupancyReport,
};
