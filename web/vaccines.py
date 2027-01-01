"""What a vaccine protects against, so that a change of brand is not a new vaccination.

A pet gets «Нобивак DHPPi» one year and «Эурикан DHPPi2» the next: the card must read the second as the repeat of the
first, not as another vaccine whose older entry stays overdue for ever. What counts is what the shot is *against*
(the protection group), not the name on the vial. A record keeps its group in ``protects``; one made before that, or
typed by hand, is read by its name here, so the old data is covered without a migration.

The catalogue is one place for the app: the search list of the form comes from it (``GET /api/vaccines/catalog``), and
the card's rule that a newer shot of the same group replaces an older one reads it too.
"""

from flask import Blueprint, jsonify
from flask_pydantic_spec import Response

from web.app import api
from web.schemas import ErrorResponse, VaccineCatalogResponse
from web.decorators import pat_allowed
from web.security import login_required
from web.vaccine_catalog import (
    GROUP_KEYS,
    GROUP_LABELS,
    GROUPS,
    PRODUCTS,
    _BY_NAME,
    _norm,
    effective_protects,
    infer_protects,
)

vaccines_bp = Blueprint("vaccines", __name__)

__all__ = [
    "GROUP_KEYS",
    "GROUP_LABELS",
    "GROUPS",
    "PRODUCTS",
    "_BY_NAME",
    "_norm",
    "effective_protects",
    "infer_protects",
    "vaccines_bp",
]


@vaccines_bp.route("/api/vaccines/catalog", methods=["GET"])
@login_required
@pat_allowed("pets:read")
@api.validate(resp=Response(HTTP_200=VaccineCatalogResponse, HTTP_401=ErrorResponse), tags=["medical-records"])
def get_catalog():
    """The vaccines the form offers to search, each with what it protects against.

    The catalogue the name field searches, so a vaccine can be picked instead of typed. What each vaccine covers is here as well, which is how changing brand is recognised as the same protection.
    """
    response = jsonify(
        {
            "groups": [
                {"key": key, "label": label, "detail": detail, "species": list(species)}
                for key, label, detail, species in GROUPS
            ],
            "products": [{"name": name, "species": list(species), "protects": key} for name, species, key in PRODUCTS],
        }
    )
    response.headers["Cache-Control"] = "private, max-age=3600"
    return response
