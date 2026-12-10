import { Router } from 'express';
import multer from 'multer';
import { deleteLead, getLeads, uploadLeads } from '../controllers/leadController';
import { requireAuth } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { asyncHandler } from '../utils/asyncHandler';
import { BadRequestError } from '../utils/errors';
import { leadIdParamSchema, listLeadsQuerySchema } from '../validators/leadValidators';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const lower = file.originalname.toLowerCase();
    const allowedExt = lower.endsWith('.csv') || lower.endsWith('.txt');
    const allowedMime =
      file.mimetype === 'text/csv' ||
      file.mimetype === 'text/plain' ||
      file.mimetype === 'application/csv' ||
      file.mimetype === 'application/vnd.ms-excel' ||
      file.mimetype === 'application/octet-stream';

    if (!allowedExt || !allowedMime) {
      cb(new BadRequestError('Only .csv and .txt files are accepted.', 'INVALID_FILE_TYPE'));
      return;
    }
    cb(null, true);
  },
});

const router = Router();

router.use(requireAuth);

router.post('/upload', upload.single('file'), asyncHandler(uploadLeads));
router.get('/', validate({ query: listLeadsQuerySchema }), asyncHandler(getLeads));
router.delete('/:id', validate({ params: leadIdParamSchema }), asyncHandler(deleteLead));

export default router;

