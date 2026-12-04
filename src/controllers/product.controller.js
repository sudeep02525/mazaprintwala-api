import Product from '../models/Product.js';
import ProductAttributeSchema from '../models/ProductAttributeSchema.js';
import PricingRule from '../models/PricingRule.js';
import Category from '../models/Category.js';
import { sendSuccess, sendError } from '../utils/response.util.js';
import { STATUS_CODES } from '../constants/error.constants.js';
import { calculateProductPrice } from '../utils/pricing.util.js';
import { searchProducts, refreshIndex } from '../services/search.service.js';
import storageService from '../services/storage.service.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Fuse from 'fuse.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);



// Helper: Interleave products evenly by category to prevent any single category dominating the catalogue
const interleaveByCategory = (items) => {
  if (!items || items.length <= 1) return items;
  const groups = {};
  for (const item of items) {
    const key = item.category?.slug || item.category?._id?.toString() || item.categoryName || 'other';
    if (!groups[key]) groups[key] = [];
    groups[key].push(item);
  }
  const keys = Object.keys(groups);
  const result = [];
  let index = 0;
  let hasMore = true;
  while (hasMore) {
    hasMore = false;
    for (const k of keys) {
      if (index < groups[k].length) {
        result.push(groups[k][index]);
        hasMore = true;
      }
    }
    index++;
  }
  return result;
};

// Helper: Attach attribute schemas and clean attributeMap to products
const attachAttributesToProducts = async (products) => {
  if (!products || products.length === 0) return products;
  const productIds = products.map((p) => p._id);
  const schemas = await ProductAttributeSchema.find({ product: { $in: productIds } }).lean();
  const schemaMap = {};
  for (const s of schemas) {
    schemaMap[s.product.toString()] = s.attributes || [];
  }
  for (const p of products) {
    p.attributes = schemaMap[p._id.toString()] || [];
    p.attributeMap = {};
    for (const attr of p.attributes) {
      p.attributeMap[attr.key] = (attr.options || []).map((o) => o.label || o.value);
    }
  }
  return products;
};

export const getAllProducts = async (req, res, next) => {
  try {
    const { category, search, featured, sort, minPrice, maxPrice, finish, material } = req.query;
    let categoryId = null;

    if (category) {
      if (category.match(/^[0-9a-fA-F]{24}$/)) {
        categoryId = category;
      } else {
        const catObj = await Category.findOne({ slug: category });
        if (catObj) {
          categoryId = catObj._id;
        } else {
          return sendSuccess(res, STATUS_CODES.OK, 'Products fetched successfully', { products: [] });
        }
      }
    }

    if (search) {
       // Use our fast fuzzy search engine
       let products = searchProducts(search);
       
       // Filter the fuzzy results if category or featured is requested
       if (categoryId) {
          products = products.filter(p => p.category && p.category._id.toString() === categoryId.toString());
       }
       if (featured === 'true') {
          products = products.filter(p => p.isFeatured);
       }
       if (minPrice) {
          products = products.filter(p => Number(p.basePrice) >= Number(minPrice));
       }
       if (maxPrice) {
          products = products.filter(p => Number(p.basePrice) <= Number(maxPrice));
       }
       
       await attachAttributesToProducts(products);
       return sendSuccess(res, STATUS_CODES.OK, 'Products fetched successfully', { products });
    }

    // Fallback to DB query if no search string
    const query = { isActive: true };
    if (categoryId) query.category = categoryId;
    if (featured === 'true') query.isFeatured = true;
    if (minPrice || maxPrice) {
      query.basePrice = {};
      if (minPrice) query.basePrice.$gte = Number(minPrice);
      if (maxPrice) query.basePrice.$lte = Number(maxPrice);
    }

    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 100;
    const skip = (page - 1) * limit;

    let sortObj = { isFeatured: -1, createdAt: -1 };
    if (sort === 'price_asc') sortObj = { basePrice: 1 };
    else if (sort === 'price_desc') sortObj = { basePrice: -1 };
    else if (sort === 'name_asc') sortObj = { name: 1 };
    else if (sort === 'name_desc') sortObj = { name: -1 };
    else if (sort === 'rating') sortObj = { averageRating: -1, reviewCount: -1 };
    else if (sort === 'newest') sortObj = { createdAt: -1 };

    let products;
    let total;

    // When viewing "All Products" without a specific category or custom sort,
    // interleave products by category so all categories (T-Shirts, Banners, Cards, Mugs, etc.) are showcased evenly
    if (!categoryId && (!sort || sort === 'popular' || sort === 'default')) {
      const allActive = await Product.find(query)
        .populate('category', 'name slug')
        .sort({ isFeatured: -1, createdAt: -1 })
        .lean();

      total = allActive.length;
      const interleaved = interleaveByCategory(allActive);
      products = interleaved.slice(skip, skip + limit);
    } else {
      products = await Product.find(query)
        .populate('category', 'name slug')
        .sort(sortObj)
        .skip(skip)
        .limit(limit)
        .lean();

      total = await Product.countDocuments(query);
    }

    await attachAttributesToProducts(products);

    return sendSuccess(res, STATUS_CODES.OK, 'Products fetched successfully', { 
      products,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    next(error);
  }
};

export const getProductByIdOrSlug = async (req, res, next) => {
  try {
    const { id } = req.params;
    const query = id.match(/^[0-9a-fA-F]{24}$/) ? { _id: id } : { slug: id };

    const product = await Product.findOne(query).populate('category', 'name slug');
    if (!product) {
      return sendError(res, STATUS_CODES.NOT_FOUND, 'Product not found');
    }

    return sendSuccess(res, STATUS_CODES.OK, 'Product fetched successfully', { product });
  } catch (error) {
    next(error);
  }
};

export const getProductSchema = async (req, res, next) => {
  try {
    const { id } = req.params;
    let productId = id;
    if (!id.match(/^[0-9a-fA-F]{24}$/)) {
      const p = await Product.findOne({ slug: id });
      if (!p) return sendError(res, STATUS_CODES.NOT_FOUND, 'Product not found');
      productId = p._id;
    }

    const schema = await ProductAttributeSchema.findOne({ product: productId });
    if (!schema) {
      return sendSuccess(res, STATUS_CODES.OK, 'No attribute schema for this product', { schema: null });
    }

    return sendSuccess(res, STATUS_CODES.OK, 'Product schema fetched successfully', { schema });
  } catch (error) {
    next(error);
  }
};

export const calculatePrice = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { configuration, quantity } = req.body;

    let productId = id;
    if (!id.match(/^[0-9a-fA-F]{24}$/)) {
      const p = await Product.findOne({ slug: id });
      if (!p) return sendError(res, STATUS_CODES.NOT_FOUND, 'Product not found');
      productId = p._id;
    }

    let [pricingRule, attributeSchema] = await Promise.all([
      PricingRule.findOne({ product: productId }),
      ProductAttributeSchema.findOne({ product: productId }),
    ]);

    if (!pricingRule) {
      const prod = await Product.findById(productId);
      if (!prod) {
        return sendError(res, STATUS_CODES.NOT_FOUND, 'Product not found');
      }
      pricingRule = {
        product: prod._id,
        basePrice: prod.basePrice || 200,
        quantityBreaks: [],
        attributeModifiers: [],
        isDemoData: true,
      };
    }

    const priceResult = calculateProductPrice(pricingRule, attributeSchema, configuration || {}, Number(quantity) || 100);

    return sendSuccess(res, STATUS_CODES.OK, 'Price calculated successfully', priceResult);
  } catch (error) {
    next(error);
  }
};

export const createProduct = async (req, res, next) => {
  try {
    const { name, name_hi, name_mr, slug, category, shortDescription, description, basePrice, mrp, artworkRequirements, attributes, quantityTiers, pricingRule, metaTitle, metaDescription, keywords, images: bodyImages } = req.body;
    const parse = (v, fallback) => { try { return v ? JSON.parse(v) : fallback; } catch { return fallback; } };

    // Process uploaded files or pre-uploaded Cloudinary URLs
    const images = [];
    if (bodyImages !== undefined) {
      const parsedImgs = Array.isArray(bodyImages) ? bodyImages : parse(bodyImages, null);
      if (Array.isArray(parsedImgs)) {
        parsedImgs.forEach((u) => {
          if (typeof u === 'string' && u.trim()) images.push(u.trim());
        });
      } else if (typeof bodyImages === 'string' && bodyImages.trim()) {
        images.push(bodyImages.trim());
      }
    }
    if (req.files && req.files.length > 0) {
      for (const file of req.files) {
        if (storageService.provider === 'cloudinary') {
          try {
            const uploaded = await storageService.uploadImage(file.path, 'maaza-printwala/products');
            images.push(uploaded.url);
            if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
          } catch (uploadErr) {
            console.error('Cloudinary product upload error, falling back to local path:', uploadErr.message);
            images.push(`/images/products/${file.filename}`);
          }
        } else {
          images.push(`/images/products/${file.filename}`);
        }
      }
    }

    const newProduct = new Product({
      name,
      ...(name_hi !== undefined ? { name_hi } : {}),
      ...(name_mr !== undefined ? { name_mr } : {}),
      slug,
      category,
      shortDescription,
      description,
      basePrice: Number(basePrice) || 0,
      mrp: mrp !== undefined ? Number(mrp) : null,
      images,
      artworkRequirements: parse(artworkRequirements, undefined),
      metaTitle,
      metaDescription,
      keywords: keywords ? (typeof keywords === 'string' ? keywords.split(',').map(k => k.trim()) : keywords) : undefined
    });

    await newProduct.save();
    
    // Create PricingRule (provided or default)
    const pr = parse(pricingRule, null);
    await PricingRule.create({
      product: newProduct._id,
      basePrice: pr?.basePrice ?? newProduct.basePrice,
      quantityBreaks: pr?.quantityBreaks ?? [],
      attributeModifiers: pr?.attributeModifiers ?? []
    });

    // Create ProductAttributeSchema (provided or default)
    const attrs = parse(attributes, []);
    const tiers = parse(quantityTiers, [100, 250, 500, 1000]);
    await ProductAttributeSchema.create({
      product: newProduct._id,
      attributes: attrs,
      quantityTiers: tiers
    });

    // Re-index search immediately so updated names work right away
    await refreshIndex().catch(err => console.error('Index refresh failed:', err));

    return sendSuccess(res, STATUS_CODES.CREATED, 'Product created successfully', { product: newProduct });
  } catch (error) {
    next(error);
  }
};

export const updateProduct = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, name_hi, name_mr, slug, category, shortDescription, description, basePrice, mrp, artworkRequirements, isActive, isFeatured, metaTitle, metaDescription, keywords, images: bodyImages } = req.body;
    
    const updateData = {};
    if (name !== undefined) updateData.name = name;
    if (name_hi !== undefined) updateData.name_hi = name_hi;
    if (name_mr !== undefined) updateData.name_mr = name_mr;
    if (slug !== undefined) updateData.slug = slug;
    if (category !== undefined) updateData.category = category;
    if (shortDescription !== undefined) updateData.shortDescription = shortDescription;
    if (description !== undefined) updateData.description = description;
    if (basePrice !== undefined) updateData.basePrice = Number(basePrice);
    if (mrp !== undefined) updateData.mrp = Number(mrp);
    if (isActive !== undefined) updateData.isActive = isActive === 'true' || isActive === true;
    if (isFeatured !== undefined) updateData.isFeatured = isFeatured === 'true' || isFeatured === true;
    if (metaTitle !== undefined) updateData.metaTitle = metaTitle;
    if (metaDescription !== undefined) updateData.metaDescription = metaDescription;
    if (keywords !== undefined) updateData.keywords = typeof keywords === 'string' ? keywords.split(',').map(k => k.trim()) : keywords;
    
    if (artworkRequirements && typeof artworkRequirements === 'string') {
      try {
        updateData.artworkRequirements = JSON.parse(artworkRequirements);
      } catch (e) {}
    }

    const product = await Product.findById(id);
    if (!product) {
      return sendError(res, STATUS_CODES.NOT_FOUND, 'Product not found');
    }

    let nextImages = null;

    if (req.files && req.files.length > 0) {
      nextImages = [];
      for (const file of req.files) {
        if (storageService.provider === 'cloudinary') {
          try {
            const uploaded = await storageService.uploadImage(file.path, 'maaza-printwala/products');
            nextImages.push(uploaded.url);
            if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
          } catch (uploadErr) {
            console.error('Cloudinary product upload error, falling back to local path:', uploadErr.message);
            nextImages.push(`/images/products/${file.filename}`);
          }
        } else {
          nextImages.push(`/images/products/${file.filename}`);
        }
      }
    } else if (bodyImages !== undefined) {
      if (Array.isArray(bodyImages)) {
        nextImages = bodyImages.filter((u) => typeof u === 'string' && u.trim()).map((u) => u.trim());
      } else if (typeof bodyImages === 'string') {
        try {
          const parsed = JSON.parse(bodyImages);
          if (Array.isArray(parsed)) {
            nextImages = parsed.filter((u) => typeof u === 'string' && u.trim()).map((u) => u.trim());
          } else {
            nextImages = bodyImages.trim() ? [bodyImages.trim()] : [];
          }
        } catch {
          nextImages = bodyImages.trim() ? [bodyImages.trim()] : [];
        }
      }
    }

    // Server-side cleanup of replaced or removed product photos (Cloudinary & local)
    if (nextImages !== null) {
      const removedUrls = (product.images || []).filter((oldUrl) => !nextImages.includes(oldUrl));
      for (const oldUrl of removedUrls) {
        try {
          await storageService.deleteImage(oldUrl);
        } catch (cleanupErr) {
          console.error('Old product image cleanup warning:', cleanupErr.message);
        }
      }
      updateData.images = nextImages;
    }

    const updatedProduct = await Product.findByIdAndUpdate(id, updateData, { new: true });
    
    // Re-index search immediately so updated names work right away
    await refreshIndex().catch(err => console.error('Index refresh failed:', err));

    return sendSuccess(res, STATUS_CODES.OK, 'Product updated successfully', { product: updatedProduct });
  } catch (error) {
    next(error);
  }
};

export const deleteProduct = async (req, res, next) => {
  try {
    const { id } = req.params;
    const product = await Product.findById(id);
    
    if (!product) {
      return sendError(res, STATUS_CODES.NOT_FOUND, 'Product not found');
    }

    // Delete images (Cloudinary & local)
    if (product.images && product.images.length > 0) {
      for (const imgUrl of product.images) {
        try {
          await storageService.deleteImage(imgUrl);
        } catch (cleanupErr) {
          console.error('Product image delete warning:', cleanupErr.message);
        }
      }
    }

    await Product.findByIdAndDelete(id);
    await PricingRule.findOneAndDelete({ product: id });
    await ProductAttributeSchema.findOneAndDelete({ product: id });
    
    // Re-index search immediately so removed products disappear right away
    await refreshIndex().catch(err => console.error('Index refresh failed:', err));

    return sendSuccess(res, STATUS_CODES.OK, 'Product deleted successfully', null);
  } catch (error) {
    next(error);
  }
};

export const updateProductSchema = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { attributes, quantityTiers } = req.body;
    const schema = await ProductAttributeSchema.findOneAndUpdate(
      { product: id },
      { attributes: attributes || [], quantityTiers: quantityTiers || [100, 250, 500, 1000] },
      { new: true, upsert: true }
    );
    return sendSuccess(res, STATUS_CODES.OK, 'Schema updated', { schema });
  } catch (e) { next(e); }
};

export const updateProductPricing = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { basePrice, quantityBreaks, attributeModifiers } = req.body;
    const rule = await PricingRule.findOneAndUpdate(
      { product: id },
      { basePrice, quantityBreaks: quantityBreaks || [], attributeModifiers: attributeModifiers || [] },
      { new: true, upsert: true }
    );
    return sendSuccess(res, STATUS_CODES.OK, 'Pricing updated', { pricingRule: rule });
  } catch (e) { next(e); }
};

export const getProductFull = async (req, res, next) => {
  try {
    const { id } = req.params;
    const [product, schema, pricingRule] = await Promise.all([
      Product.findById(id).populate('category', 'name slug'),
      ProductAttributeSchema.findOne({ product: id }),
      PricingRule.findOne({ product: id }),
    ]);
    if (!product) return sendError(res, STATUS_CODES.NOT_FOUND, 'Product not found');
    return sendSuccess(res, STATUS_CODES.OK, 'Product fetched', { product, schema, pricingRule });
  } catch (e) { next(e); }
};
