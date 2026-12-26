import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types, FilterQuery } from 'mongoose';
import * as bcrypt from 'bcrypt';
import { User, UserDocument, UserRole, UserStatus } from '../schemas/user.schema';
import { CreatePhotographerDto, UpdatePhotographerDto, PhotographerQueryDto } from './dto/photographer.dto';

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function locationRegex(value: string): RegExp {
  const words = value.trim().split(/[_\s]+/).map(escapeRegex);
  return new RegExp(words.join('[_\\s,.-]*'), 'i');
}

@Injectable()
export class PhotographersService {
  constructor(
    @InjectModel(User.name) private userModel: Model<UserDocument>,
  ) {}

  async create(createPhotographerDto: CreatePhotographerDto): Promise<UserDocument> {
    // Check if email already exists
    const email = createPhotographerDto.email.toLowerCase();
    const existingPhotographer = await this.userModel.findOne({
      email,
      deletedAt: { $exists: false }
    });
    if (existingPhotographer) {
      throw new BadRequestException('Photographer with this email already exists');
    }

    const { password, ...profile } = createPhotographerDto;
    const createdPhotographer = new this.userModel({
      ...profile,
      email,
      password: await bcrypt.hash(password, 12),
      type: UserRole.PHOTOGRAPHER,
    });
    return createdPhotographer.save();
  }

  async findAll(queryDto: PhotographerQueryDto): Promise<{ data: UserDocument[]; total: number; page: number; limit: number }> {
    const {
      page = 1,
      limit = 10,
      specialty,
      isAvailable,
      minPrice,
      maxPrice,
      minDailyFees,
      maxDailyFees,
      minRating,
      sortBy = 'createdAt',
      sortOrder = 'desc',
      search,
      district,
      districtCities,
      city,
      availableDate,
    } = queryDto;
    const pageSize = Math.min(limit, 10);

    // Build filter query
    const filter: FilterQuery<UserDocument> = {
      type: UserRole.PHOTOGRAPHER,
      status: UserStatus.ACTIVE,
      isBlocked: { $ne: true },
    };

    if (specialty) {
      filter.specialties = { $in: [specialty] };
    }

    if (isAvailable !== undefined) {
      filter.isAvailable = isAvailable;
    }

    if (minPrice !== undefined || maxPrice !== undefined) {
      filter.pricePerHour = {};
      if (minPrice !== undefined) filter.pricePerHour.$gte = minPrice;
      if (maxPrice !== undefined) filter.pricePerHour.$lte = maxPrice;
    }

    if (minDailyFees !== undefined || maxDailyFees !== undefined) {
      filter.minimumDailyFees = {};
      if (minDailyFees !== undefined) {
        filter.minimumDailyFees.$gte = minDailyFees;
      }
      if (maxDailyFees !== undefined) {
        filter.minimumDailyFees.$lte = maxDailyFees;
      }
    }

    if (minRating !== undefined) {
      filter.rating = { $gte: minRating };
    }

    if (search?.trim()) {
      const searchRegex = new RegExp(escapeRegex(search.trim()), 'i');
      filter.name = searchRegex;
    }

    if (district) {
      const districtCityValues = districtCities
        ?.split(',')
        .map((value) => value.trim())
        .filter(Boolean)
        .slice(0, 100);
      const districtFilters: FilterQuery<UserDocument>[] = [
        { district: locationRegex(district) },
      ];

      if (districtCityValues?.length) {
        districtFilters.push({
          city: { $in: districtCityValues.map(locationRegex) },
        });
      }

      filter.$and = [{ $or: districtFilters }];
    }

    if (city) {
      filter.city = locationRegex(city);
    }

    if (availableDate) {
      const dayStart = new Date(`${availableDate}T00:00:00.000Z`);
      const nextDay = new Date(dayStart);
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      filter.occupiedDates = {
        $not: { $elemMatch: { $gte: dayStart, $lt: nextDay } },
      };
    }

    // Exclude soft deleted
    filter.deletedAt = { $exists: false };

    // Build sort object
    const sort: Record<string, 1 | -1> = {};
    sort[sortBy] = sortOrder === 'asc' ? 1 : -1;

    // Execute queries
    const [data, total] = await Promise.all([
      this.userModel
        .find(filter)
        .select('-password -occupiedDates')
        .sort(sort)
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .exec(),
      this.userModel.countDocuments(filter).exec(),
    ]);

    return {
      data,
      total,
      page,
      limit: pageSize,
    };
  }

  async findOne(id: string): Promise<UserDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid photographer ID');
    }

    const photographer = await this.userModel.findOne({ _id: id, type: UserRole.PHOTOGRAPHER, isBlocked: { $ne: true }, deletedAt: { $exists: false } }).select('-password').exec();
    if (!photographer) {
      throw new NotFoundException(`Photographer with ID ${id} not found`);
    }
    return photographer;
  }

  async findByEmail(email: string): Promise<UserDocument | null> {
    return this.userModel.findOne({ email: email.toLowerCase(), type: UserRole.PHOTOGRAPHER, deletedAt: { $exists: false } }).select('-password').exec();
  }

  async update(id: string, updatePhotographerDto: UpdatePhotographerDto): Promise<UserDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid photographer ID');
    }

    // Check if email is being updated and if it already exists
    if (updatePhotographerDto.email) {
      const existingPhotographer = await this.userModel.findOne({
        email: updatePhotographerDto.email.toLowerCase(),
        _id: { $ne: id },
        deletedAt: { $exists: false },
      });
      if (existingPhotographer) {
        throw new BadRequestException('Photographer with this email already exists');
      }
    }

    const updateData = {
      ...updatePhotographerDto,
      ...(updatePhotographerDto.email ? { email: updatePhotographerDto.email.toLowerCase() } : {}),
    };
    const updatedPhotographer = await this.userModel
      .findOneAndUpdate({ _id: id, type: UserRole.PHOTOGRAPHER, deletedAt: { $exists: false } }, updateData, { new: true, runValidators: true })
      .select('-password')
      .exec();

    if (!updatedPhotographer) {
      throw new NotFoundException(`Photographer with ID ${id} not found`);
    }

    return updatedPhotographer;
  }

  async remove(id: string): Promise<void> {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid photographer ID');
    }

    // Soft delete
    const result = await this.userModel.findOneAndUpdate(
      { _id: id, type: UserRole.PHOTOGRAPHER, deletedAt: { $exists: false } },
      { deletedAt: new Date() },
      { new: true }
    ).exec();

    if (!result) {
      throw new NotFoundException(`Photographer with ID ${id} not found`);
    }
  }

  async getSpecialties(): Promise<string[]> {
    const photographers = await this.userModel.find({ type: UserRole.PHOTOGRAPHER, deletedAt: { $exists: false } }, 'specialties').exec();
    const specialties = new Set<string>();
    photographers.forEach((p) => {
      p.specialties.forEach((s) => specialties.add(s));
    });
    return Array.from(specialties).sort();
  }

  async getStats(): Promise<{ total: number; available: number; averageRating: number; averagePrice: number; maxDailyFees: number }> {
    const [total, available, ratingStats, priceStats, dailyFeeStats] = await Promise.all([
      this.userModel.countDocuments({ type: UserRole.PHOTOGRAPHER, deletedAt: { $exists: false } }).exec(),
      this.userModel.countDocuments({ type: UserRole.PHOTOGRAPHER, isAvailable: true, deletedAt: { $exists: false } }).exec(),
      this.userModel.aggregate([
        { $match: { type: UserRole.PHOTOGRAPHER, deletedAt: { $exists: false } } },
        { $group: { _id: null, avgRating: { $avg: '$rating' } } },
      ]).exec(),
      this.userModel.aggregate([
        { $match: { type: UserRole.PHOTOGRAPHER, deletedAt: { $exists: false } } },
        { $group: { _id: null, avgPrice: { $avg: '$pricePerHour' } } },
      ]).exec(),
      this.userModel.aggregate([
        {
          $match: {
            type: UserRole.PHOTOGRAPHER,
            status: UserStatus.ACTIVE,
            isBlocked: { $ne: true },
            minimumDailyFees: { $type: 'number' },
            deletedAt: { $exists: false },
          },
        },
        { $group: { _id: null, maxDailyFees: { $max: '$minimumDailyFees' } } },
      ]).exec(),
    ]);

    return {
      total,
      available,
      averageRating: ratingStats[0]?.avgRating || 0,
      averagePrice: priceStats[0]?.avgPrice || 0,
      maxDailyFees: dailyFeeStats[0]?.maxDailyFees || 0,
    };
  }
}