import { Module } from '@nestjs/common';

import { OrganizationsModule } from '../organizations/organizations.module';
import { ContactsController } from './contacts.controller';
import { ContactsService } from './contacts.service';

@Module({
  imports: [OrganizationsModule],
  controllers: [ContactsController],
  providers: [ContactsService],
})
export class ContactsModule {}
