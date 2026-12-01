import { useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "react-hot-toast";
import { apiRequest } from "../services/api";

export function useGoogleLoginRedirect() {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const handled = useRef(false);

    useEffect(() => {
        const code = searchParams.get("code");
        const failed = searchParams.get("error") === "google_failed";
        if ((!code && !failed) || handled.current) return;
        handled.current = true;

        setSearchParams({}, { replace: true });

        if (!code) {
            toast.error("Google login failed. Please try again.");
            return;
        }

        apiRequest("/auth/google/exchange", {
            method: "POST",
            body: JSON.stringify({ code }),
        })
            .then((data) => {
                localStorage.setItem("token", data.token);
                navigate("/dashboard", { replace: true });
            })
            .catch(() => toast.error("Google login failed. Please try again."));
    }, [searchParams, setSearchParams, navigate]);
}