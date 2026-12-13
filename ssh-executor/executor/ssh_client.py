
import paramiko

HOST = "localhost"
PORT = 2222
USERNAME = "sandbox"
KEY_PATH = "/home/arpit/.ssh/local_pi_test"


def execute_command(command):
    ssh = paramiko.SSHClient()
    ssh.load_system_host_keys()
    try:
        ssh.connect(
            hostname=HOST,
            port=PORT,
            username=USERNAME,
            key_filename=KEY_PATH,
            timeout=5
        )

        print("Connected successfully!")

        stdin, stdout, stderr = ssh.exec_command(
            command,
            timeout=10
        )

        output = stdout.read().decode()
        error = stderr.read().decode()

        exit_code = stdout.channel.recv_exit_status()

        print("Output:", output)
        print("Error:", error)
        print("Exit code:", exit_code)

    finally:
        ssh.close()


if __name__ == "__main__":
    command = input("Enter remote command: ")
    execute_command(command)
