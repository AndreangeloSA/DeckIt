from django.core.management.base import BaseCommand

from apps.cards.services import import_pt_cards


class Command(BaseCommand):

    def handle(self, *args, **kwargs):

        import_pt_cards()

        self.stdout.write(
            self.style.SUCCESS(
                "Cards imported successfully"
            )
        )