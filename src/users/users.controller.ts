import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UsePipes,
  ValidationPipe,
  HttpCode,
  HttpStatus,
  UseInterceptors,
  UploadedFile,
  UploadedFiles,
  Res,
  UseGuards,
} from '@nestjs/common';
import { FileFieldsInterceptor, FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiQuery,
  ApiConsumes,
  ApiBody,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { UsersService } from './users.service';
import {
  CreateUserFirstDto,
  CreateUserSecondDto,
  UpdateUserDto,
  UpdateOccupiedDatesDto,
  UpdateUserStatusDto,
  UserQueryDto,
  LoginDto,
  VerifyOtpDto,
  ForgotPasswordDto,
  VerifyPasswordResetOtpDto,
  ResetPasswordDto,
  UpdateUserBlockDto,
  UpdateUserRatingDto,
} from './dto/user.dto';
import { User, UserRole } from '../schemas/user.schema';
import { JwtService } from '@nestjs/jwt';
import { MAX_IMAGE_FILE_SIZE, MAX_VIDEO_FILE_SIZE } from '../common/services/file-upload.service';
import { ProfileVideo } from '../schemas/profile-video.schema';
import { UserAuthGuard } from './user-auth.guard';
import { AdminSelfGuard } from '../admins/admin-auth.guard';

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
  ) { }

  @Post('signup')
  @ApiOperation({ summary: 'Create user first step - name, email, password only' })
  @ApiResponse({ status: 201, description: 'User first step data received' })
  @ApiResponse({ status: 400, description: 'Bad request - validation error' })
  @UsePipes(new ValidationPipe({ transform: true }))
  async createFirst(@Body() createUserFirstDto: CreateUserFirstDto) {
    return this.usersService.sendRegistrationOtp(createUserFirstDto);
  }

  @Post('verify-otp')
  @ApiOperation({ summary: 'Verify registration email OTP' })
  @ApiResponse({ status: 200, description: 'Email verified successfully' })
  @ApiResponse({ status: 400, description: 'Invalid or expired verification code' })
  @UsePipes(new ValidationPipe({ transform: true }))
  async verifyOtp(@Body() verifyOtpDto: VerifyOtpDto) {
    return this.usersService.verifyRegistrationOtp(verifyOtpDto.email, verifyOtpDto.otp);
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ValidationPipe({ transform: true }))
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.usersService.sendPasswordResetOtp(dto.email);
  }

  @Post('verify-password-reset-otp')
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ValidationPipe({ transform: true }))
  async verifyPasswordResetOtp(@Body() dto: VerifyPasswordResetOtpDto) {
    return this.usersService.verifyPasswordResetOtp(dto.email, dto.otp);
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @UsePipes(new ValidationPipe({ transform: true }))
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.usersService.resetPassword(dto.email, dto.otp, dto.password);
  }

  @Post('profileSetup')
  @ApiOperation({ summary: 'Submit user profile details and profile image' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        email: { type: 'string', format: 'email' },
        type: { type: 'string', enum: ['ADMIN', 'PHOTOGRAPHER', 'PARTNER', 'SUPER-ADMIN'] },
        phone: { type: 'string' },
        city: { type: 'string' },
        country: { type: 'string' },
        state: { type: 'string' },
        district: { type: 'string' },
        address1: { type: 'string' },
        address2: { type: 'string' },
        minimumDailyFees: { type: 'number', minimum: 0 },
        latitude: { type: 'number' },
        longitude: { type: 'number' },
        file: { type: 'string', format: 'binary' },
      },
      required: ['email'],
    },
  })
  @ApiResponse({ status: 201, description: 'User second step data received' })
  @ApiResponse({ status: 400, description: 'Bad request - validation error' })
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'file', maxCount: 1 },
      { name: 'identityProof', maxCount: 1 },
    ]),
  )
  @UsePipes(new ValidationPipe({ transform: true }))
  async createSecond(
    @Body() createUserSecondDto: CreateUserSecondDto,
    @UploadedFiles()
    files?: { file?: Express.Multer.File[]; identityProof?: Express.Multer.File[] },
  ): Promise<any> {
    const result = await this.usersService.createSecondStep(
      createUserSecondDto,
      files?.file?.[0],
      files?.identityProof?.[0],
    );
    const accessToken = await this.jwtService.signAsync({
      sub: String(result.data._id),
      type: result.data.type,
      accountCollection: 'users',
    });
    return {
      ...result,
      accessToken,
      data: {
        ...result.data.toJSON(),
        accessToken,
      },
    };
  }             

  @Post('login')
  @ApiOperation({ summary: 'User login' })
  @ApiResponse({ status: 200, description: 'Login successful', type: User })
  @ApiResponse({ status: 400, description: 'Invalid credentials' })
  @UsePipes(new ValidationPipe({ transform: true }))
  async login(@Body() loginDto: LoginDto, @Res() res: Response): Promise<void> {
    const account = await this.usersService.validateUser(loginDto);
    if (!account.success) {
      res.status(HttpStatus.BAD_REQUEST).json({ message: account.message });
      return;
    }

    const accessToken = await this.jwtService.signAsync({
      sub: String(account?.user?._id),
      type: account?.user?.type,
      accountCollection: account.accountCollection,
    });
    res.json({
      ...account?.user?.toJSON(),
      accessToken,
      accountCollection: account.accountCollection,
      message: account.message
    });
  }

  @Get()
  @ApiOperation({ summary: 'Get all users with pagination and filters' })
  @ApiResponse({ status: 200, description: 'List of users with pagination info' })
  @UsePipes(new ValidationPipe({ transform: true }))
  async findAll(@Query() queryDto: UserQueryDto) {
    return this.usersService.findAll(queryDto);
  }

  @Get('stats')
  @ApiOperation({ summary: 'Get user statistics' })
  @ApiResponse({ status: 200, description: 'User statistics' })
  async getStats() {
    return this.usersService.getStats();
  }

  @Get(':id/profile-videos')
  @ApiOperation({ summary: 'Get profile videos for a photographer' })
  @ApiParam({ name: 'id', description: 'Photographer user ID' })
  @ApiResponse({ status: 200, description: 'Photographer profile videos', type: [ProfileVideo] })
  async getProfileVideos(@Param('id') id: string): Promise<ProfileVideo[]> {
    return this.usersService.findProfileVideos(id);
  }

  @Delete(':id/profile-videos/:slot')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove a photographer profile video slot' })
  @ApiParam({ name: 'id', description: 'Photographer user ID' })
  @ApiParam({ name: 'slot', description: 'Media slot (0 to 4)' })
  @ApiResponse({ status: 204, description: 'Profile video removed successfully' })
  @ApiResponse({ status: 400, description: 'Invalid photographer ID or video slot' })
  @ApiResponse({ status: 404, description: 'Photographer not found' })
  async removeProfileVideo(
    @Param('id') id: string,
    @Param('slot') slot: string,
  ): Promise<void> {
    return this.usersService.removeProfileVideo(id, Number(slot));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a user by ID' })
  @ApiParam({ name: 'id', description: 'User ID' })
  @ApiResponse({ status: 200, description: 'User found', type: User })
  @ApiResponse({ status: 404, description: 'User not found' })
  @ApiResponse({ status: 400, description: 'Invalid ID format' })
  async findOne(@Param('id') id: string): Promise<User> {
    return this.usersService.findOne(id);
  }

  @Patch(':id')
  @UseGuards(UserAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update user details' })
  @ApiConsumes('application/json')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string', example: 'John Doe' },
        email: { type: 'string', example: 'john.doe@example.com' },
        password: { type: 'string', example: 'securePassword123' },
        type: { type: 'string', enum: ['ADMIN', 'PHOTOGRAPHER', 'PARTNER', 'SUPERADMIN'], example: 'PARTNER' },
        phone: { type: 'string', example: '+1234567890' },
        profileVideoLinks: {
          type: 'array',
          items: { type: 'string', format: 'url' },
          example: ['https://www.youtube.com/watch?v=WEyBSr7YZ2E'],
        },
        minimumDailyFees: { type: 'number', minimum: 0, example: 5000 },
        city: { type: 'string', example: 'New York' },
        country: { type: 'string', example: 'USA' },
        address1: { type: 'string', example: '123 Main St' },
        address2: { type: 'string', example: 'Apt 4B' },
        dob: { type: 'string', format: 'date', example: '1990-01-31' },
        age: {
          type: 'integer',
          readOnly: true,
          description: 'Calculated from the date of birth.',
        },
        isActive: { type: 'boolean', example: true },
      },
    },
  })
  @ApiParam({ name: 'id', description: 'User ID' })
  @ApiResponse({ status: 200, description: 'User updated successfully', type: User })
  @ApiResponse({ status: 404, description: 'User not found' })
  @ApiResponse({ status: 400, description: 'Invalid ID format' })
  @ApiResponse({ status: 409, description: 'Conflict - email already exists' })
  @UsePipes(new ValidationPipe({ transform: true }))
  async update(
    @Param('id') id: string,
    @Body() updateUserDto: UpdateUserDto,
  ): Promise<User> {
    return this.usersService.update(id, updateUserDto);
  }

  @Patch(':id/admin-profile')
  @UseGuards(AdminSelfGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update photographer details from the admin console' })
  @ApiParam({ name: 'id', description: 'Photographer user ID' })
  @UsePipes(new ValidationPipe({ transform: true }))
  async updatePhotographerFromAdmin(
    @Param('id') id: string,
    @Body() updateUserDto: UpdateUserDto,
  ): Promise<User> {
    return this.usersService.update(id, updateUserDto);
  }

  @Patch(':id/admin-profile-picture')
  @UseGuards(AdminSelfGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update a photographer profile picture from the admin console' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_FILE_SIZE } }))
  async updatePhotographerProfilePictureFromAdmin(
    @Param('id') id: string,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<User> {
    return this.usersService.updateProfilePicture(id, file);
  }

  @Patch(':id/admin-identity-proof')
  @UseGuards(AdminSelfGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update a photographer identity proof from the admin console' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('identityProof', { limits: { fileSize: MAX_IMAGE_FILE_SIZE } }))
  async updatePhotographerIdentityProofFromAdmin(
    @Param('id') id: string,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<User> {
    return this.usersService.updateIdentityProof(id, file);
  }

  @Patch(':id/profile-picture')
  @UseGuards(UserAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update user profile picture' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @ApiParam({ name: 'id', description: 'User ID' })
  @ApiResponse({ status: 200, description: 'Profile picture updated successfully', type: User })
  @UseInterceptors(FileInterceptor('file'))
  async updateProfilePicture(
    @Param('id') id: string,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<User> {
    return this.usersService.updateProfilePicture(id, file);
  }

  @Patch(':id/identity-proof')
  @UseGuards(UserAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update a photographer identity proof image' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('identityProof'))
  async updateIdentityProof(
    @Param('id') id: string,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<User> {
    return this.usersService.updateIdentityProof(id, file);
  }

  @Delete(':id/profile-picture')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove a user profile picture' })
  @ApiParam({ name: 'id', description: 'User ID' })
  @ApiResponse({ status: 204, description: 'Profile picture removed successfully' })
  @ApiResponse({ status: 404, description: 'User not found' })
  async removeProfilePicture(@Param('id') id: string): Promise<void> {
    return this.usersService.removeProfilePicture(id);
  }

  @Patch(':id/admin-profile-videos/:slot')
  @UseGuards(AdminSelfGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Replace a photographer profile video from the admin console' })
  @ApiConsumes('multipart/form-data')
  @ApiParam({ name: 'id', description: 'Photographer user ID' })
  @ApiParam({ name: 'slot', description: 'Media slot (0 to 4)' })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_VIDEO_FILE_SIZE } }))
  async updatePhotographerVideoFromAdmin(
    @Param('id') id: string,
    @Param('slot') slot: string,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<ProfileVideo> {
    return this.usersService.updateProfileVideo(id, Number(slot), file);
  }

  @Patch(':id/profile-videos/:slot')
  @UseGuards(UserAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update a photographer profile video slot' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @ApiParam({ name: 'id', description: 'Photographer user ID' })
  @ApiParam({ name: 'slot', description: 'Media slot (0 to 4)' })
  @ApiResponse({ status: 200, description: 'Profile video updated successfully', type: ProfileVideo })
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_VIDEO_FILE_SIZE } }),
  )
  async updateProfileVideo(
    @Param('id') id: string,
    @Param('slot') slot: string,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<ProfileVideo> {
    return this.usersService.updateProfileVideo(id, Number(slot), file);
  }

  @Patch(':id/profile-video')
  @UseGuards(UserAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update the first photographer profile video slot' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @ApiParam({ name: 'id', description: 'Photographer user ID' })
  @ApiResponse({ status: 200, description: 'Profile video updated successfully', type: ProfileVideo })
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_VIDEO_FILE_SIZE } }),
  )
  async updateFirstProfileVideo(
    @Param('id') id: string,
    @UploadedFile() file?: Express.Multer.File,
  ): Promise<ProfileVideo> {
    return this.usersService.updateProfileVideo(id, 0, file);
  }

  @Patch(':id/occupied-dates')
  @UseGuards(UserAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Replace a user\'s occupied dates' })
  @ApiParam({ name: 'id', description: 'User ID' })
  @ApiResponse({ status: 200, description: 'Occupied dates updated successfully', type: User })
  @ApiResponse({ status: 400, description: 'Invalid user ID or date list' })
  @ApiResponse({ status: 404, description: 'User not found' })
  @UsePipes(new ValidationPipe({ transform: true }))
  async updateOccupiedDates(
    @Param('id') id: string,
    @Body() updateDto: UpdateOccupiedDatesDto,
  ): Promise<User> {
    return this.usersService.updateOccupiedDates(id, updateDto);
  }

  @Patch(':id/block')
  @UseGuards(AdminSelfGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Block or unblock a user account' })
  @ApiParam({ name: 'id', description: 'User ID' })
  @ApiResponse({ status: 200, description: 'User block status updated successfully', type: User })
  @ApiResponse({ status: 400, description: 'Invalid user ID or block status' })
  @ApiResponse({ status: 404, description: 'User not found' })
  @UsePipes(new ValidationPipe({ transform: true }))
  async updateUserBlock(
    @Param('id') id: string,
    @Body() updateDto: UpdateUserBlockDto,
  ): Promise<User> {
    return this.usersService.updateBlockStatus(id, updateDto.isBlocked);
  }

  @Patch(':id/rating')
  @UseGuards(AdminSelfGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update a photographer rating' })
  @ApiParam({ name: 'id', description: 'Photographer user ID' })
  @ApiResponse({ status: 200, description: 'Photographer rating updated successfully', type: User })
  @UsePipes(new ValidationPipe({ transform: true }))
  async updatePhotographerRating(
    @Param('id') id: string,
    @Body() updateDto: UpdateUserRatingDto,
  ): Promise<User> {
    return this.usersService.update(id, { rating: updateDto.rating });
  }

  @Patch(':id/status')
  @UseGuards(AdminSelfGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update a photographer approval status' })
  @ApiParam({ name: 'id', description: 'Photographer user ID' })
  @ApiResponse({ status: 200, description: 'Photographer status updated successfully', type: User })
  @ApiResponse({ status: 400, description: 'Invalid photographer ID or status' })
  @ApiResponse({ status: 404, description: 'Photographer not found' })
  @UsePipes(new ValidationPipe({ transform: true }))
  async updatePhotographerStatus(
    @Param('id') id: string,
    @Body() updateDto: UpdateUserStatusDto,
  ): Promise<User> {
    return this.usersService.updatePhotographerStatus(id, updateDto.status);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a user' })
  @ApiParam({ name: 'id', description: 'User ID' })
  @ApiResponse({ status: 204, description: 'User deleted successfully' })
  @ApiResponse({ status: 404, description: 'User not found' })
  @ApiResponse({ status: 400, description: 'Invalid ID format' })
  async remove(@Param('id') id: string): Promise<void> {
    return this.usersService.remove(id);
  }
}