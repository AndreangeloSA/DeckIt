from django.db import models

class Card(models.Model):

    id = models.AutoField(primary_key=True)
    name = models.CharField(max_length=100)
    type = models.CharField(max_length=50)
    frameType = models.CharField(max_length=50, null=True)
    desc = models.TextField()
    atk = models.IntegerField(null=True)
    defense = models.IntegerField(null=True)
    level = models.IntegerField(null=True)
    race = models.CharField(max_length=50)
    attribute = models.CharField(max_length=50, null =True, default="unknown")
    name_pt = models.CharField(max_length=100, blank=True, default="")
    desc_pt = models.TextField(blank=True, default="")
    #image field used only for local storage if necessary
    #image = models.ImageField(upload_to="images/", blank=True)

    def __str__(self):
        return self.name