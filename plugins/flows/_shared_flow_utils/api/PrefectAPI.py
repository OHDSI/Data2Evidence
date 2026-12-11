import httpx
import logging
import traceback
from time import time
from jwt import decode
from pydantic import SecretStr

from prefect.blocks.system import Secret
from prefect.input.actions import delete_flow_run_input
from prefect.variables import Variable

from _shared_flow_utils.types import AuthToken, AppTokenPayload, User


# The flow-run input jobplugins stores the user's tokens under.
AUTH_TOKEN_INPUT_KEY = "authtoken"


def get_auth_token_from_input(flow_run_id = None) -> AuthToken:
    iter = AuthToken.receive(key_prefix=AUTH_TOKEN_INPUT_KEY, timeout=300, poll_interval=3, flow_run_id=flow_run_id)
    return iter.next()


def preload_auth_tokens(flow_run_id = None) -> None:
    """
    Read the user's tokens at the start of a flow run, keep them in memory, and
    delete the "authtoken" flow-run input they came from.

    jobplugins puts the tokens on the flow run as that input and deletes it 5
    minutes after the run starts, and the tokens are otherwise read only on
    first use. A flow that first calls an API after more than 5 minutes (e.g.
    the WebAPI cache clear at the end of data characterization) would find the
    input gone (#3815), so flows that do so call this first.

    Prefect keeps flow-run inputs until they are deleted (there is no TTL), so
    the input is deleted as soon as it has been read, leaving the tokens in
    Prefect for seconds. jobplugins' 5-minute deletion stays as a fallback for
    runs that never reach this point.

    In development (Prefect variable is_dev_env) no input is sent, so this
    skips the read, as BaseAPI.get_options does.
    """
    if Variable.get("is_dev_env"):
        return
    GetAuthTokens.initialize_tokens(flow_run_id)

    # The tokens are in memory now. If the delete fails, the run can still
    # continue and jobplugins' fallback deletion removes the input later.
    try:
        delete_flow_run_input(key=AUTH_TOKEN_INPUT_KEY, flow_run_id=flow_run_id)
    except Exception as error:
        logging.getLogger(__name__).warning(
            f"Could not delete the {AUTH_TOKEN_INPUT_KEY} flow run input after reading it; "
            f"jobplugins' fallback deletion will remove it: {error!r}"
        )


class GetAuthTokens:
    auth_token: SecretStr = None
    refresh_token: SecretStr = None
    third_party_token: SecretStr = None
    _initialized = False

    @classmethod
    def initialize_tokens(cls, flow_run_id = None) -> None:
        if cls._initialized:
            return
        tokens: AuthToken = get_auth_token_from_input(flow_run_id)
        cls.auth_token = getattr(tokens, "token", None)
        cls.refresh_token = getattr(tokens, "thirdpartyrefreshtoken", None)
        cls.third_party_token = getattr(tokens, "thirdpartytoken", None)
        cls._initialized = True


    @classmethod
    def get_auth_token(cls, flow_run_id = None) -> SecretStr:
        if not cls._initialized:
            cls.initialize_tokens(flow_run_id)
        if cls.auth_token is None:
            raise RuntimeError("No auth token available. Please ensure the flow run input is provided.")
        return cls.auth_token

    @classmethod
    def get_refresh_token(cls) -> SecretStr:
        if not cls._initialized:
            cls.initialize_tokens()
        if cls.refresh_token is None:
            raise RuntimeError("No refresh token available. Please ensure the flow run input is provided.")
        return cls.refresh_token

    @classmethod
    def get_third_party_token(cls) -> SecretStr:
        if not cls._initialized:
            cls.initialize_tokens()
        if cls.third_party_token is None:
            raise RuntimeError("No third party token available. Please ensure the flow run input is provided.")

        decoded_exp = decode(cls.third_party_token.get_secret_value(), options={"verify_signature": False}).get("exp")

        if decoded_exp and time() <= decoded_exp:
            # Third party token is still valid
            return cls.third_party_token
        else:
            try:
                # Refresh and return the new third party token
                cls.refresh_third_party_token()
                return cls.third_party_token
            except Exception as e:
                traceback.print_exc()
                raise RuntimeError("Unable to get a valid third-party token after refresh.") from e

    @classmethod
    def refresh_third_party_token(cls) -> None:
        cls.get_refresh_token()

        refresh_token_endpoint = Secret.load("refresh-token-endpoint")
        refresh_token_client_id = Secret.load("refresh-token-client-id")
        refresh_token_client_secret = Secret.load("refresh-token-client-secret")

        if not all([refresh_token_endpoint, refresh_token_client_id, refresh_token_client_secret]):
            raise RuntimeError("Missing required secrets for token refresh")

        payload = {
            "grant_type": "refresh_token",
            "refresh_token": cls.refresh_token.get_secret_value(),
            "client_id": refresh_token_client_id.get(),
            "client_secret": refresh_token_client_secret.get(),
        }

        response = httpx.post(
            refresh_token_endpoint.get(),
            data=payload,
            headers={"Content-Type": "application/x-www-form-urlencoded"},
        )

        response.raise_for_status()
        id_token = response.json().get("id_token")
        if not id_token:
            raise RuntimeError("The response does not contain a valid 'id_token'.")
        cls.third_party_token = SecretStr(id_token)


def build_user_from_token(token: SecretStr) -> User:
    if token:
        raw_token = token.get_secret_value().replace("Bearer ", "")
        decoded_token = decode(raw_token, options={"verify_signature": False})
        user = {
            "user_id": decoded_token.get("oid", decoded_token.get("sub", "")),
            "name": decoded_token.get("name", ""),
            "email": decoded_token.get("email", ""),
        }
    else:
        user = {
            "user_id": "",
            "name": "",
            "email": "",
        }
    return User(**user)
